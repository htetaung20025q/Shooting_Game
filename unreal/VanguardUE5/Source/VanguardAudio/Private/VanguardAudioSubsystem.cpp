#include "VanguardAudioSubsystem.h"
#include "Components/AudioComponent.h"
#include "Kismet/GameplayStatics.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, VanguardAudio);

void UVanguardAudioSubsystem::Deinitialize()
{
    StopAllVehicleLoops();
    Super::Deinitialize();
}

void UVanguardAudioSubsystem::UpdateConstantHelicopterRotor(
    bool bHasActiveHelicopter,
    float DistanceMeters,
    bool bPlayerInHelicopter,
    USoundBase* RotorLoopSound)
{
    constexpr float MaxHearDistanceMeters = 260.0f;

    if (!bHasActiveHelicopter || !RotorLoopSound || (!bPlayerInHelicopter && DistanceMeters >= MaxHearDistanceMeters))
    {
        if (HelicopterRotorComp && HelicopterRotorComp->IsPlaying())
        {
            HelicopterRotorComp->FadeOut(0.15f, 0.0f);
        }
        return;
    }

    if (!HelicopterRotorComp)
    {
        HelicopterRotorComp = UGameplayStatics::SpawnSound2D(GetWorld(), RotorLoopSound, 0.01f, 1.0f, 0.0f, nullptr, false, false);
    }

    if (HelicopterRotorComp)
    {
        // Constant 1.0x pitch multiplier for steady helicopter rotor presence
        HelicopterRotorComp->SetPitchMultiplier(1.0f);
        float TargetVolume = 0.72f;
        if (!bPlayerInHelicopter)
        {
            const float Atten = FMath::Clamp(1.0f - (DistanceMeters / MaxHearDistanceMeters), 0.08f, 1.0f);
            TargetVolume = 0.62f * Atten * Atten;
        }
        HelicopterRotorComp->SetVolumeMultiplier(TargetVolume);
        if (!HelicopterRotorComp->IsPlaying())
        {
            HelicopterRotorComp->Play();
        }
    }
}

void UVanguardAudioSubsystem::StopAllVehicleLoops()
{
    if (HelicopterRotorComp)
    {
        HelicopterRotorComp->Stop();
        HelicopterRotorComp = nullptr;
    }
}

void UVanguardAudioSubsystem::PlaySeekerTone(bool bLocked, USoundBase* AcquiringCue, USoundBase* LockedCue)
{
    USoundBase* Cue = bLocked ? LockedCue : AcquiringCue;
    if (Cue && GetWorld())
    {
        UGameplayStatics::PlaySound2D(GetWorld(), Cue, bLocked ? 0.55f : 0.35f, 1.0f);
    }
}
