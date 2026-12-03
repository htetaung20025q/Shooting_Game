#include "VanguardWeaponComponent.h"
#include "VanguardHomingMissile.h"
#include "Kismet/GameplayStatics.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, VanguardWeapons);

UVanguardWeaponComponent::UVanguardWeaponComponent()
{
    PrimaryComponentTick.bCanEverTick = true;

    LoadoutSlots = {
        { TEXT("ma1_carbine"), 35, 175 },
        { TEXT("usp45_pistol"), 12, 60 },
        { TEXT("stinger_manpads"), 1, 4 }
    };
}

void UVanguardWeaponComponent::TickComponent(
    float DeltaTime,
    ELevelTick TickType,
    FActorComponentTickFunction* ThisTickFunction)
{
    Super::TickComponent(DeltaTime, TickType, ThisTickFunction);

    if (FireCooldownSec > 0.0f)
    {
        FireCooldownSec = FMath::Max(0.0f, FireCooldownSec - DeltaTime);
    }

    if (bIsReloading)
    {
        ReloadElapsedSec += DeltaTime;
        ReloadProgress01 = FMath::Clamp(ReloadElapsedSec / FMath::Max(0.25f, ActiveReloadDurationSec), 0.0f, 1.0f);
        if (ReloadElapsedSec >= ActiveReloadDurationSec)
        {
            bIsReloading = false;
            ReloadElapsedSec = 0.0f;
            ReloadProgress01 = 0.0f;

            if (LoadoutSlots.IsValidIndex(ActiveSlotIndex))
            {
                FVanguardWeaponSpecRow Spec;
                const int32 MagCap = LookupWeaponSpec(ActiveWeaponId, Spec) ? Spec.MagazineSize : 30;
                FVanguardWeaponSlotRuntime& Slot = LoadoutSlots[ActiveSlotIndex];
                const int32 Needed = FMath::Max(0, MagCap - Slot.AmmoInMag);
                const int32 LoadAmt = FMath::Min(Needed, Slot.AmmoReserve);
                Slot.AmmoInMag += LoadAmt;
                Slot.AmmoReserve -= LoadAmt;
                SyncActiveSlotCounters();
            }
        }
    }
}

void UVanguardWeaponComponent::SyncActiveSlotCounters()
{
    if (LoadoutSlots.IsValidIndex(ActiveSlotIndex))
    {
        ActiveWeaponId = LoadoutSlots[ActiveSlotIndex].WeaponId;
        AmmoInMag = LoadoutSlots[ActiveSlotIndex].AmmoInMag;
        AmmoReserve = LoadoutSlots[ActiveSlotIndex].AmmoReserve;
    }
}

void UVanguardWeaponComponent::SelectSlot(int32 SlotIndex)
{
    ActiveSlotIndex = FMath::Clamp(SlotIndex, 0, 3);
    bIsReloading = false;
    ReloadElapsedSec = 0.0f;
    ReloadProgress01 = 0.0f;
    TargetLockState = FVanguardTargetLockState{};
    if (ActiveSlotIndex < 3)
    {
        SyncActiveSlotCounters();
    }
}

bool UVanguardWeaponComponent::StartReload()
{
    if (bIsReloading || !LoadoutSlots.IsValidIndex(ActiveSlotIndex))
    {
        return false;
    }
    FVanguardWeaponSpecRow Spec;
    const int32 MagCap = LookupWeaponSpec(ActiveWeaponId, Spec) ? Spec.MagazineSize : 30;
    ActiveReloadDurationSec = LookupWeaponSpec(ActiveWeaponId, Spec) ? Spec.ReloadDurationSec : 2.25f;

    const FVanguardWeaponSlotRuntime& Slot = LoadoutSlots[ActiveSlotIndex];
    if (Slot.AmmoInMag >= MagCap || Slot.AmmoReserve <= 0)
    {
        return false;
    }

    bIsReloading = true;
    ReloadElapsedSec = 0.0f;
    ReloadProgress01 = 0.0f;
    TargetLockState = FVanguardTargetLockState{};
    return true;
}

bool UVanguardWeaponComponent::TryFireWeapon(const FVector& EyeOriginCm, const FVector& AimDir, bool bIsAds)
{
    if (bIsReloading || FireCooldownSec > 0.0f || !LoadoutSlots.IsValidIndex(ActiveSlotIndex))
    {
        return false;
    }

    FVanguardWeaponSlotRuntime& Slot = LoadoutSlots[ActiveSlotIndex];
    if (Slot.AmmoInMag <= 0)
    {
        StartReload();
        return false;
    }

    FVanguardWeaponSpecRow Spec;
    const bool bHasSpec = LookupWeaponSpec(Slot.WeaponId, Spec);
    const float Rpm = bHasSpec ? FMath::Max(20.0f, Spec.RPM) : 600.0f;
    const float BaseDmg = bHasSpec ? Spec.BaseDamage : 36.0f;
    const float MaxRangeCm = (bHasSpec ? Spec.MaxRangeMeters : 180.0f) * static_cast<float>(VanguardCoords::MetersToUnrealCm);

    Slot.AmmoInMag--;
    SyncActiveSlotCounters();
    FireCooldownSec = 60.0f / Rpm;

    UWorld* World = GetWorld();
    if (!World)
    {
        return true;
    }

    // FIM-92 Stinger Homing SAM Launch
    if (bHasSpec && Spec.ProjectileType == EVanguardProjectileType::HomingMissile)
    {
        UClass* SpawnClass = HomingMissileClass ? HomingMissileClass.Get() : AVanguardHomingMissile::StaticClass();
        FActorSpawnParameters SpawnParams;
        SpawnParams.Owner = GetOwner();
        SpawnParams.Instigator = Cast<APawn>(GetOwner());

        const FVector MuzzlePos = EyeOriginCm + AimDir.GetSafeNormal() * 90.0f;
        if (AVanguardHomingMissile* Missile = World->SpawnActor<AVanguardHomingMissile>(SpawnClass, MuzzlePos, AimDir.Rotation(), SpawnParams))
        {
            AActor* Target = (TargetLockState.Status == EVanguardTargetLockStatus::Locked) ? TargetLockState.LockedActor.Get() : nullptr;
            Missile->LaunchMissile(AimDir, Target, BaseDmg, FMath::Max(8.0f, Spec.SplashRadiusMeters));
        }
        TargetLockState = FVanguardTargetLockState{};
        return true;
    }

    // Hitscan ballistic trace (with ADS vs Hip spread cone)
    const int32 Pellets = bHasSpec ? FMath::Clamp(Spec.Pellets, 1, 12) : 1;
    const float SpreadRad = bIsAds ? 0.0025f : 0.025f;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(VanguardHitscan), true, GetOwner());

    for (int32 p = 0; p < Pellets; ++p)
    {
        const FVector ShotDir = FMath::VRandCone(AimDir.GetSafeNormal(), SpreadRad);
        const FVector EndCm = EyeOriginCm + ShotDir * MaxRangeCm;
        FHitResult Hit;
        if (World->LineTraceSingleByChannel(Hit, EyeOriginCm, EndCm, ECC_Visibility, Params) && Hit.GetActor())
        {
            UGameplayStatics::ApplyPointDamage(
                Hit.GetActor(),
                BaseDmg,
                ShotDir,
                Hit,
                GetOwner() ? GetOwner()->GetInstigatorController() : nullptr,
                GetOwner(),
                UDamageType::StaticClass()
            );
        }
    }
    return true;
}

void UVanguardWeaponComponent::UpdateTargetLockSeeker(
    float DeltaTime,
    const FVector& EyeOriginCm,
    const FVector& AimDir,
    const TArray<AActor*>& CandidateTargets)
{
    FVanguardWeaponSpecRow Spec;
    if (!LookupWeaponSpec(ActiveWeaponId, Spec) || Spec.ProjectileType != EVanguardProjectileType::HomingMissile || AmmoInMag <= 0 || bIsReloading)
    {
        TargetLockState = FVanguardTargetLockState{};
        return;
    }

    const float MaxRangeCm = FMath::Max(100.0f, Spec.LockOnRangeMeters) * static_cast<float>(VanguardCoords::MetersToUnrealCm);
    const float ConeRad = FMath::DegreesToRadians(FMath::Max(3.0f, Spec.LockOnConeDeg));
    const float LockDuration = FMath::Max(0.25f, Spec.LockOnDurationSec);
    const FVector AimNorm = AimDir.GetSafeNormal();

    AActor* BestTarget = nullptr;
    float BestAngle = ConeRad;
    float BestDistCm = 0.0f;

    UWorld* World = GetWorld();
    FCollisionQueryParams LosParams(SCENE_QUERY_STAT(StingerLOS), false, GetOwner());

    for (AActor* Candidate : CandidateTargets)
    {
        if (!IsValid(Candidate) || Candidate == GetOwner()) continue;
        const FVector TargetCenter = Candidate->GetActorLocation() + FVector(0.0f, 0.0f, 145.0f);
        const FVector ToTarget = TargetCenter - EyeOriginCm;
        const float DistCm = ToTarget.Size();
        if (DistCm < 400.0f || DistCm > MaxRangeCm) continue;

        const FVector Dir = ToTarget / DistCm;
        const float AngleRad = FMath::Acos(FMath::Clamp(FVector::DotProduct(AimNorm, Dir), -1.0f, 1.0f));
        if (AngleRad > BestAngle) continue;

        // Anti-wallhack LOS verification
        if (World)
        {
            FHitResult LosHit;
            if (World->LineTraceSingleByChannel(LosHit, EyeOriginCm, TargetCenter - Dir * 250.0f, ECC_Visibility, LosParams) && LosHit.GetActor() != Candidate)
            {
                continue;
            }
        }

        BestAngle = AngleRad;
        BestTarget = Candidate;
        BestDistCm = DistCm;
    }

    if (!BestTarget)
    {
        TargetLockState.Progress01 = FMath::Max(0.0f, TargetLockState.Progress01 - DeltaTime * 1.45f);
        if (TargetLockState.Progress01 <= 0.01f)
        {
            TargetLockState.Status = EVanguardTargetLockStatus::Scanning;
            TargetLockState.LockedActor = nullptr;
            TargetLockState.DistanceMeters = 0.0f;
        }
        else
        {
            TargetLockState.Status = EVanguardTargetLockStatus::Acquiring;
        }
        return;
    }

    if (TargetLockState.LockedActor.Get() != BestTarget)
    {
        TargetLockState.LockedActor = BestTarget;
        TargetLockState.Progress01 = 0.0f;
    }

    TargetLockState.DistanceMeters = BestDistCm * static_cast<float>(VanguardCoords::UnrealCmToMeters);
    TargetLockState.Progress01 = FMath::Min(1.0f, TargetLockState.Progress01 + DeltaTime / LockDuration);
    TargetLockState.Status = (TargetLockState.Progress01 >= 1.0f)
        ? EVanguardTargetLockStatus::Locked
        : EVanguardTargetLockStatus::Acquiring;
}

bool UVanguardWeaponComponent::LookupWeaponSpec(FName WeaponId, FVanguardWeaponSpecRow& OutRow) const
{
    if (!WeaponsDataTable)
    {
        return false;
    }
    if (const FVanguardWeaponSpecRow* Row = WeaponsDataTable->FindRow<FVanguardWeaponSpecRow>(WeaponId, TEXT("LookupWeaponSpec")))
    {
        OutRow = *Row;
        return true;
    }
    return false;
}

FVector UVanguardWeaponComponent::ComputeHomingMissileVelocityCm(
    const FVector& MissilePosCm,
    const FVector& CurrentVelCm,
    const FVector& TargetPosCm,
    const FVector& TargetVelCm,
    float DeltaTime,
    float MaxSpeedMetersPerSec,
    float MaxTurnRateRadPerSec)
{
    const float SafeDt = FMath::Clamp(DeltaTime, 0.0f, 0.1f);
    if (SafeDt <= KINDA_SMALL_NUMBER)
    {
        return CurrentVelCm;
    }

    const float MaxSpeedCm = MaxSpeedMetersPerSec * static_cast<float>(VanguardCoords::MetersToUnrealCm);
    const float CurrentSpeedCm = CurrentVelCm.Size();
    const float NextSpeedCm = FMath::Min(MaxSpeedCm, FMath::Max(CurrentSpeedCm, 4800.0f) + 12500.0f * SafeDt);

    const FVector ToTarget = TargetPosCm - MissilePosCm;
    const float DistCm = ToTarget.Size();
    if (DistCm < 1.0f)
    {
        return CurrentVelCm;
    }

    const float LeadTime = FMath::Min(1.8f, DistCm / FMath::Max(NextSpeedCm, 5500.0f));
    const FVector InterceptPos = TargetPosCm + TargetVelCm * LeadTime;
    const FVector DesiredDir = (InterceptPos - MissilePosCm).GetSafeNormal();
    if (DesiredDir.IsNearlyZero())
    {
        return CurrentVelCm;
    }

    const FVector CurDir = CurrentSpeedCm > 1.0f ? (CurrentVelCm / CurrentSpeedCm) : DesiredDir;
    const float Dot = FMath::Clamp(FVector::DotProduct(CurDir, DesiredDir), -1.0f, 1.0f);
    const float AngleRad = FMath::Acos(Dot);
    const float MaxTurnRad = MaxTurnRateRadPerSec * SafeDt;

    if (AngleRad <= MaxTurnRad || AngleRad < 1e-4f)
    {
        return DesiredDir * NextSpeedCm;
    }

    const FVector Axis = FVector::CrossProduct(CurDir, DesiredDir).GetSafeNormal();
    if (Axis.IsNearlyZero())
    {
        return DesiredDir * NextSpeedCm;
    }

    const FQuat TurnQuat(Axis, MaxTurnRad);
    return (TurnQuat.RotateVector(CurDir)).GetSafeNormal() * NextSpeedCm;
}
