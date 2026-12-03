#include "VanguardArtilleryComponent.h"
#include "VanguardTypes.h"
#include "Kismet/GameplayStatics.h"

UVanguardArtilleryComponent::UVanguardArtilleryComponent()
{
    PrimaryComponentTick.bCanEverTick = true;
}

void UVanguardArtilleryComponent::BeginDeployMortar()
{
    PrepareStage = EVanguardMortarPrepareStage::BaseplateSet;
    PrepareElapsedSec = 0.0f;
    PrepareProgress01 = 0.0f;
}

void UVanguardArtilleryComponent::StowMortar()
{
    PrepareStage = EVanguardMortarPrepareStage::Stowed;
    PrepareElapsedSec = 0.0f;
    PrepareProgress01 = 0.0f;
}

void UVanguardArtilleryComponent::PinTargetLocation(const FVector& WorldLocationCm, float MapHalfBoundsMeters)
{
    const double ClampCm = static_cast<double>(FMath::Max(50.0f, MapHalfBoundsMeters - 6.0f)) * VanguardCoords::MetersToUnrealCm;
    PinnedTargetCm.X = FMath::Clamp(WorldLocationCm.X, -ClampCm, ClampCm);
    PinnedTargetCm.Y = FMath::Clamp(WorldLocationCm.Y, -ClampCm, ClampCm);
    PinnedTargetCm.Z = WorldLocationCm.Z;
    bHasPinnedTarget = true;
}

bool UVanguardArtilleryComponent::FireArtillerySalvo(const FVector& TargetLocationCm)
{
    if (PrepareStage != EVanguardMortarPrepareStage::Ready || SalvosRemaining <= 0 || CooldownRemainingSec > 0.0f)
    {
        return false;
    }

    SalvosRemaining--;
    CooldownRemainingSec = CooldownDurationSec;
    PinnedTargetCm = TargetLocationCm;
    bHasPinnedTarget = true;

    for (int32 i = 0; i < 3; ++i)
    {
        const float Angle = FMath::FRandRange(0.0f, TWO_PI);
        const float DispersionCm = (i == 0) ? 150.0f : FMath::FRandRange(320.0f, 780.0f);
        FPendingShell Shell;
        Shell.TargetCm = TargetLocationCm + FVector(FMath::Cos(Angle) * DispersionCm, FMath::Sin(Angle) * DispersionCm, 0.0f);
        Shell.RemainingSec = 2.1f + static_cast<float>(i) * 0.65f;
        PendingShells.Add(Shell);
    }
    return true;
}

void UVanguardArtilleryComponent::TickComponent(
    float DeltaTime,
    ELevelTick TickType,
    FActorComponentTickFunction* ThisTickFunction)
{
    Super::TickComponent(DeltaTime, TickType, ThisTickFunction);

    if (CooldownRemainingSec > 0.0f)
    {
        CooldownRemainingSec = FMath::Max(0.0f, CooldownRemainingSec - DeltaTime);
    }

    if (PrepareStage == EVanguardMortarPrepareStage::BaseplateSet || PrepareStage == EVanguardMortarPrepareStage::BarrelLocked)
    {
        PrepareElapsedSec += DeltaTime;
        PrepareProgress01 = FMath::Clamp(PrepareElapsedSec / PrepareDurationSec, 0.0f, 1.0f);
        if (PrepareProgress01 >= 0.45f && PrepareStage == EVanguardMortarPrepareStage::BaseplateSet)
        {
            PrepareStage = EVanguardMortarPrepareStage::BarrelLocked;
        }
        if (PrepareProgress01 >= 1.0f)
        {
            PrepareStage = EVanguardMortarPrepareStage::Ready;
        }
    }

    for (int32 i = PendingShells.Num() - 1; i >= 0; --i)
    {
        PendingShells[i].RemainingSec -= DeltaTime;
        if (PendingShells[i].RemainingSec > 0.0f)
        {
            continue;
        }

        const FVector ImpactCm = PendingShells[i].TargetCm;
        PendingShells.RemoveAtSwap(i);

        if (GetWorld())
        {
            UGameplayStatics::ApplyRadialDamageWithFalloff(
                GetWorld(),
                MaxBlastDamage,
                MaxBlastDamage * 0.25f,
                ImpactCm,
                BlastRadiusCm * 0.30f,
                BlastRadiusCm,
                1.0f,
                UDamageType::StaticClass(),
                TArray<AActor*>(),
                GetOwner(),
                GetOwner() ? GetOwner()->GetInstigatorController() : nullptr
            );
        }
        OnShellImpact.Broadcast(ImpactCm);
    }
}
