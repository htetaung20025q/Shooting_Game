#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "VanguardTypes.h"
#include "VanguardCharacter.generated.h"

class UCameraComponent;
class UVanguardWeaponComponent;
class AVanguardVehicleBase;

UENUM(BlueprintType)
enum class EVanguardHitZone : uint8
{
    Head  UMETA(DisplayName = "Head"),
    Torso UMETA(DisplayName = "Torso"),
    Limb  UMETA(DisplayName = "Limb")
};

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FOnVanguardHealthChanged, float, NewHealth, float, MaxHealthValue);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnVanguardCharacterEliminated, AActor*, InstigatorActor);

/**
 * Phase 5 Core Tactical FPS Character:
 * - Stand (176cm) / Crouch (120cm) / Prone (78cm) with overhead clearance sweep
 * - Stamina-gated sprint, ADS FOV blending, camera recoil kick & recovery
 * - Health, 3-zone hitbox damage (Head/Torso/Limb), and Field Medkit channel (+55 HP / 3.2s)
 * - Weapon Component (Slots 1-3 + Slot 4 120mm Mortar) and Vehicle Boarding state
 */
UCLASS()
class VANGUARDCHARACTERS_API AVanguardCharacter : public ACharacter
{
    GENERATED_BODY()

public:
    AVanguardCharacter();

    virtual void Tick(float DeltaTime) override;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Vanguard|Camera")
    TObjectPtr<UCameraComponent> FirstPersonCamera;

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Vanguard|Weapons")
    TObjectPtr<UVanguardWeaponComponent> WeaponComponent;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Vanguard|Combat")
    EVanguardFaction Faction = EVanguardFaction::Tatmadaw;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Combat")
    float Health = 100.0f;

    UPROPERTY(EditDefaultsOnly, BlueprintReadOnly, Category = "Vanguard|Combat")
    float MaxHealth = 100.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Combat")
    bool bIsAlive = true;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Combat")
    int32 MedkitsRemaining = 2;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Combat")
    bool bIsHealing = false;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Combat")
    float HealProgress01 = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Movement")
    float Stamina = 100.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Movement")
    EVanguardStance CurrentStance = EVanguardStance::Stand;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Camera")
    bool bIsAimingDownSights = false;

    UPROPERTY(EditDefaultsOnly, BlueprintReadOnly, Category = "Vanguard|Camera")
    float BaseFovDeg = 85.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Vehicle")
    TWeakObjectPtr<AVanguardVehicleBase> MountedVehicle;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Events")
    FOnVanguardHealthChanged OnHealthChanged;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Events")
    FOnVanguardCharacterEliminated OnEliminated;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Movement")
    void MoveInput(float RightAxis, float ForwardAxis, bool bWantsSprint);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Camera")
    void LookInput(float YawDelta, float PitchDelta);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Camera")
    void SetAimDownSights(bool bNewAds);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Camera")
    void ApplyWeaponRecoilKick(float PitchDeg, float YawDeg);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Movement")
    bool RequestStanceChange(EVanguardStance DesiredStance);

    UFUNCTION(BlueprintPure, Category = "Vanguard|Movement")
    bool HasOverheadClearance(float TargetFullHeightCm) const;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Combat")
    float ApplyZonedDamage(float BaseDamage, EVanguardHitZone Zone, float HeadMult, float LimbMult, AActor* DamageCauser);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Combat")
    bool StartFieldMedkitHeal();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Combat")
    void CancelFieldMedkitHeal();

private:
    static constexpr float HealChannelDurationSec = 3.2f;
    static constexpr float HealAmountHp = 55.0f;

    float HealElapsedSec = 0.0f;
    float CurrentFovDeg = 85.0f;
    float PendingRecoilPitch = 0.0f;
    float PendingRecoilYaw = 0.0f;
    bool bSprintRequested = false;

    void UpdateStaminaAndSpeed(float DeltaTime);
    void UpdateHealChannel(float DeltaTime);
    void UpdateCameraFovAndRecoil(float DeltaTime);
};
