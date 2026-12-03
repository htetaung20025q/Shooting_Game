#include "VanguardHomingMissile.h"
#include "VanguardWeaponComponent.h"
#include "Kismet/GameplayStatics.h"

AVanguardHomingMissile::AVanguardHomingMissile()
{
    PrimaryActorTick.bCanEverTick = true;
    bReplicates = true;
    SetReplicateMovement(true);
}

void AVanguardHomingMissile::LaunchMissile(
    const FVector& InitialDirection,
    AActor* InLockedTarget,
    float InDamage,
    float InSplashRadiusMeters)
{
    const FVector Dir = InitialDirection.GetSafeNormal();
    CurrentVelocityCm = Dir * 7400.0f; // 74 m/s initial launch speed
    LockedTarget = InLockedTarget;
    BaseDamage = InDamage;
    SplashRadiusCm = InSplashRadiusMeters * static_cast<float>(VanguardCoords::MetersToUnrealCm);
    AgeSec = 0.0f;
    bDetonated = false;
    SetActorRotation(Dir.Rotation());
}

void AVanguardHomingMissile::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    if (bDetonated)
    {
        return;
    }

    AgeSec += DeltaTime;
    if (AgeSec >= MaxLifetimeSec)
    {
        DetonateAt(GetActorLocation());
        return;
    }

    const FVector CurrentPos = GetActorLocation();
    if (LockedTarget.IsValid())
    {
        const FVector TargetPos = LockedTarget->GetActorLocation() + FVector(0.0f, 0.0f, 145.0f);
        const FVector TargetVel = LockedTarget->GetVelocity();

        if (AgeSec >= 0.16f)
        {
            CurrentVelocityCm = UVanguardWeaponComponent::ComputeHomingMissileVelocityCm(
                CurrentPos, CurrentVelocityCm, TargetPos, TargetVel, DeltaTime, 145.0f, 4.2f
            );
        }
        else
        {
            CurrentVelocityCm *= (1.0f + DeltaTime * 1.4f);
        }

        const FVector NextPos = CurrentPos + CurrentVelocityCm * DeltaTime;
        if (FVector::Dist(CurrentPos, TargetPos) <= ProximityFuseCm || FVector::Dist(NextPos, TargetPos) <= ProximityFuseCm)
        {
            DetonateAt(TargetPos);
            return;
        }
    }
    else
    {
        // Target destroyed mid-flight -> ballistic arc
        CurrentVelocityCm.Z -= 320.0f * DeltaTime;
    }

    const FVector StepNext = CurrentPos + CurrentVelocityCm * DeltaTime;
    FHitResult Hit;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(StingerSweep), false, this);
    Params.AddIgnoredActor(GetOwner());
    if (GetWorld() && GetWorld()->LineTraceSingleByChannel(Hit, CurrentPos, StepNext, ECC_Visibility, Params))
    {
        DetonateAt(Hit.ImpactPoint);
        return;
    }

    SetActorLocation(StepNext);
    if (!CurrentVelocityCm.IsNearlyZero())
    {
        SetActorRotation(CurrentVelocityCm.Rotation());
    }
}

void AVanguardHomingMissile::DetonateAt(const FVector& ImpactLocation)
{
    if (bDetonated)
    {
        return;
    }
    bDetonated = true;

    if (GetWorld())
    {
        UGameplayStatics::ApplyRadialDamageWithFalloff(
            GetWorld(),
            BaseDamage * 1.35f,
            BaseDamage * 0.35f,
            ImpactLocation,
            SplashRadiusCm * 0.35f,
            SplashRadiusCm,
            1.0f,
            UDamageType::StaticClass(),
            TArray<AActor*>(),
            this,
            GetInstigatorController()
        );
    }
    Destroy();
}
