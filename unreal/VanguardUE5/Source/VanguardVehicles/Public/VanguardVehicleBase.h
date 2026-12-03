#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Pawn.h"
#include "VanguardTypes.h"
#include "VanguardVehicleBase.generated.h"

class USoundBase;

UENUM(BlueprintType)
enum class EVanguardVehicleCoverMaterial : uint8
{
    SolidArmor UMETA(DisplayName = "Solid Armor (0.22x)"),
    CargoBed   UMETA(DisplayName = "Cargo Bed (0.36x)"),
    Canvas     UMETA(DisplayName = "Canvas Canopy (0.84x)"),
    Glass      UMETA(DisplayName = "Windshield Glass (0.65x -> 0.96x)"),
    Tire       UMETA(DisplayName = "Tire (0.42x)")
};

USTRUCT(BlueprintType)
struct VANGUARDVEHICLES_API FVanguardVehicleSeat
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Seat")
    FName SeatRole = TEXT("DRIVER");

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Seat")
    FVector LocalOffsetCm = FVector::ZeroVector;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Seat")
    bool bIsBedSeat = false;

    UPROPERTY(BlueprintReadOnly, Category = "Seat")
    TWeakObjectPtr<APawn> Occupant;
};

/**
 * Phase 5 Full Vehicle Base Pawn:
 * - Presets matching VANGUARD's 5 vehicles (8-seat 6x6 Truck, 6-seat Ford Raptor, APC, 105mm Tank, 4-seat UH-60 Helicopter)
 * - Wheel ground-contact verification, destructible glass/tires, and ballistic cover multipliers
 * - Multi-seat passenger attachment/synchronization + safe ground-traced disembarking
 * - Constant 1.0x Helicopter rotor audio routing via UVanguardAudioSubsystem
 */
UCLASS()
class VANGUARDVEHICLES_API AVanguardVehicleBase : public APawn
{
    GENERATED_BODY()

public:
    AVanguardVehicleBase();

    virtual void Tick(float DeltaTime) override;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vanguard|Vehicle")
    EVanguardVehicleType VehicleType = EVanguardVehicleType::MilitaryTruck;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vanguard|Vehicle")
    float MaxHealth = 1650.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Vehicle")
    float CurrentHealth = 1650.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Vehicle")
    bool bGlassIntact = true;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Vehicle")
    bool bDestroyed = false;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Vehicle")
    int32 GroundedWheelCount = 4;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vanguard|Audio")
    TObjectPtr<USoundBase> HelicopterRotorLoopSound = nullptr;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Vanguard|Vehicle")
    TArray<FVanguardVehicleSeat> Seats;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Vehicle")
    void ConfigureVehiclePreset(EVanguardVehicleType InType);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Vehicle")
    int32 TryBoardPawn(APawn* Candidate, bool bPreferDriver);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Vehicle")
    bool DisembarkPawn(APawn* Occupant, FVector& OutSafeExitLocationCm);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Vehicle")
    void EjectAllOccupants();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Combat")
    bool ApplyVehicleBallisticDamage(float RawDamage, EVanguardVehicleCoverMaterial HitMaterial, float& OutTransmittedCoverMultiplier);

    UFUNCTION(BlueprintPure, Category = "Vanguard|Physics")
    int32 CountGroundedWheels(float SuspensionRayLengthCm = 110.0f) const;
};
