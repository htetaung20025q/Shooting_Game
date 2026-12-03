#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "VanguardAudioSubsystem.generated.h"

class UAudioComponent;
class USoundBase;

/**
 * Centralized Audio Subsystem translating VANGUARD's AudioManager & VehicleAudioSynth rules:
 * - Constant 1.0x pitch/rate Helicopter rotor loop (inside cockpit AND distance-attenuated from ground)
 * - FIM-92 Stinger IR Seeker acquiring growl & locked high-pitch chime
 * - 3D spatial weapon / explosion / 120mm mortar sound routing
 */
UCLASS()
class VANGUARDAUDIO_API UVanguardAudioSubsystem : public UWorldSubsystem
{
    GENERATED_BODY()

public:
    virtual void Deinitialize() override;

    /** Maintains a rock-steady 1.0x helicopter rotor loop (zero pitch warble). */
    UFUNCTION(BlueprintCallable, Category = "Vanguard|Audio")
    void UpdateConstantHelicopterRotor(bool bHasActiveHelicopter, float DistanceMeters, bool bPlayerInHelicopter, USoundBase* RotorLoopSound);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Audio")
    void StopAllVehicleLoops();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Audio")
    void PlaySeekerTone(bool bLocked, USoundBase* AcquiringCue, USoundBase* LockedCue);

private:
    UPROPERTY(Transient)
    TObjectPtr<UAudioComponent> HelicopterRotorComp = nullptr;
};
