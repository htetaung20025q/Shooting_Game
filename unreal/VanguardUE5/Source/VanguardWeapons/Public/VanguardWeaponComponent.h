#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "VanguardTypes.h"
#include "VanguardWeaponComponent.generated.h"

class AVanguardHomingMissile;

USTRUCT(BlueprintType)
struct VANGUARDWEAPONS_API FVanguardTargetLockState
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly, Category = "LockOn")
    EVanguardTargetLockStatus Status = EVanguardTargetLockStatus::Idle;

    UPROPERTY(BlueprintReadOnly, Category = "LockOn")
    float Progress01 = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "LockOn")
    TWeakObjectPtr<AActor> LockedActor;

    UPROPERTY(BlueprintReadOnly, Category = "LockOn")
    float DistanceMeters = 0.0f;
};

USTRUCT(BlueprintType)
struct VANGUARDWEAPONS_API FVanguardWeaponSlotRuntime
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Slot")
    FName WeaponId = TEXT("ma1_carbine");

    UPROPERTY(BlueprintReadOnly, Category = "Slot")
    int32 AmmoInMag = 35;

    UPROPERTY(BlueprintReadOnly, Category = "Slot")
    int32 AmmoReserve = 175;
};

/**
 * Full Phase 5 Weapon System Component:
 * - 3-slot firearm/launcher loadout + Slot 4 (120mm Heavy Mortar)
 * - RPM cadence, reload state machine, hitscan ballistic trace + damage falloff
 * - Live FIM-92 Stinger IR Target Lock seeker (anti-wallhack LOS check, helicopter priority)
 */
UCLASS(ClassGroup=(Vanguard), meta=(BlueprintSpawnableComponent))
class VANGUARDWEAPONS_API UVanguardWeaponComponent : public UActorComponent
{
    GENERATED_BODY()

public:
    UVanguardWeaponComponent();

    virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

    UPROPERTY(EditDefaultsOnly, BlueprintReadOnly, Category = "Vanguard|Weapons")
    TObjectPtr<UDataTable> WeaponsDataTable = nullptr;

    UPROPERTY(EditDefaultsOnly, BlueprintReadOnly, Category = "Vanguard|Weapons")
    TSubclassOf<AVanguardHomingMissile> HomingMissileClass;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vanguard|Weapons")
    TArray<FVanguardWeaponSlotRuntime> LoadoutSlots;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Weapons")
    int32 ActiveSlotIndex = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Weapons")
    FName ActiveWeaponId = TEXT("ma1_carbine");

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Weapons")
    int32 AmmoInMag = 35;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Weapons")
    int32 AmmoReserve = 175;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Weapons")
    bool bIsReloading = false;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Weapons")
    float ReloadProgress01 = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|LockOn")
    FVanguardTargetLockState TargetLockState;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Weapons")
    void SelectSlot(int32 SlotIndex);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Weapons")
    bool TryFireWeapon(const FVector& EyeOriginCm, const FVector& AimDir, bool bIsAds);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Weapons")
    bool StartReload();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|LockOn")
    void UpdateTargetLockSeeker(float DeltaTime, const FVector& EyeOriginCm, const FVector& AimDir, const TArray<AActor*>& CandidateTargets);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Weapons")
    bool LookupWeaponSpec(FName WeaponId, FVanguardWeaponSpecRow& OutRow) const;

    UFUNCTION(BlueprintPure, Category = "Vanguard|LockOn")
    static FVector ComputeHomingMissileVelocityCm(
        const FVector& MissilePosCm,
        const FVector& CurrentVelCm,
        const FVector& TargetPosCm,
        const FVector& TargetVelCm,
        float DeltaTime,
        float MaxSpeedMetersPerSec = 145.0f,
        float MaxTurnRateRadPerSec = 4.2f
    );

private:
    float FireCooldownSec = 0.0f;
    float ReloadElapsedSec = 0.0f;
    float ActiveReloadDurationSec = 2.25f;

    void SyncActiveSlotCounters();
};
