#include "VanguardVehicleBase.h"
#include "VanguardAudioSubsystem.h"
#include "Kismet/GameplayStatics.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, VanguardVehicles);

AVanguardVehicleBase::AVanguardVehicleBase()
{
    PrimaryActorTick.bCanEverTick = true;
    bReplicates = true;
    SetReplicateMovement(true);
    ConfigureVehiclePreset(EVanguardVehicleType::MilitaryTruck);
}

void AVanguardVehicleBase::ConfigureVehiclePreset(EVanguardVehicleType InType)
{
    VehicleType = InType;
    Seats.Reset();

    switch (InType)
    {
    case EVanguardVehicleType::MilitaryTruck:
        MaxHealth = 1650.0f;
        Seats = {
            { TEXT("DRIVER"),         FVector(186, -56, 118), false, nullptr },
            { TEXT("PASSENGER_FR"),   FVector(186,  56, 118), false, nullptr },
            { TEXT("BED_LEFT"),       FVector(  8, -82, 106), true,  nullptr },
            { TEXT("BED_RIGHT"),      FVector(  8,  82, 106), true,  nullptr },
            { TEXT("BED_LEFT_MID"),   FVector(-96, -82, 106), true,  nullptr },
            { TEXT("BED_RIGHT_MID"),  FVector(-96,  82, 106), true,  nullptr },
            { TEXT("BED_LEFT_REAR"),  FVector(-195,-82, 106), true,  nullptr },
            { TEXT("BED_RIGHT_REAR"), FVector(-195, 82, 106), true,  nullptr }
        };
        break;

    case EVanguardVehicleType::FordRaptor:
        MaxHealth = 1150.0f;
        Seats = {
            { TEXT("DRIVER"),       FVector( 62, -48, 102), false, nullptr },
            { TEXT("PASSENGER_FR"), FVector( 62,  48, 102), false, nullptr },
            { TEXT("PASSENGER_RL"), FVector(-34, -48, 102), false, nullptr },
            { TEXT("PASSENGER_RR"), FVector(-34,  48, 102), false, nullptr },
            { TEXT("BED_LEFT"),     FVector(-150,-56,  94), true,  nullptr },
            { TEXT("BED_RIGHT"),    FVector(-150, 56,  94), true,  nullptr }
        };
        break;

    case EVanguardVehicleType::Tank:
        MaxHealth = 3200.0f;
        Seats = {
            { TEXT("DRIVER"),       FVector(165, -46, 105), false, nullptr },
            { TEXT("PASSENGER_FR"), FVector(165,  46, 105), false, nullptr }
        };
        break;

    case EVanguardVehicleType::Helicopter:
        MaxHealth = 1450.0f;
        Seats = {
            { TEXT("DRIVER"),       FVector(165, -46, 78), false, nullptr },
            { TEXT("PASSENGER_FR"), FVector(165,  46, 78), false, nullptr },
            { TEXT("BED_LEFT"),     FVector( 25, -62, 72), true,  nullptr },
            { TEXT("BED_RIGHT"),    FVector( 25,  62, 72), true,  nullptr }
        };
        break;

    default: // APC
        MaxHealth = 2200.0f;
        Seats = {
            { TEXT("DRIVER"),       FVector(170, -50, 110), false, nullptr },
            { TEXT("PASSENGER_FR"), FVector(170,  50, 110), false, nullptr },
            { TEXT("BED_LEFT"),     FVector(-40, -68, 102), true,  nullptr },
            { TEXT("BED_RIGHT"),    FVector(-40,  68, 102), true,  nullptr }
        };
        break;
    }

    CurrentHealth = MaxHealth;
    bDestroyed = false;
    bGlassIntact = true;
}

void AVanguardVehicleBase::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);

    if (VehicleType != EVanguardVehicleType::Helicopter)
    {
        GroundedWheelCount = CountGroundedWheels();
        return;
    }

    // Drive constant 1.0x helicopter rotor loop both inside cockpit and from ground
    if (UWorld* World = GetWorld())
    {
        if (UVanguardAudioSubsystem* AudioSub = World->GetSubsystem<UVanguardAudioSubsystem>())
        {
            const APawn* LocalPawn = UGameplayStatics::GetPlayerPawn(World, 0);
            const bool bPlayerInside = (LocalPawn == this) || Seats.ContainsByPredicate([LocalPawn](const FVanguardVehicleSeat& S) {
                return S.Occupant.Get() == LocalPawn;
            });
            const float DistMeters = LocalPawn
                ? FVector::Dist(LocalPawn->GetActorLocation(), GetActorLocation()) * static_cast<float>(VanguardCoords::UnrealCmToMeters)
                : 0.0f;
            AudioSub->UpdateConstantHelicopterRotor(!bDestroyed, DistMeters, bPlayerInside, HelicopterRotorLoopSound);
        }
    }
}

int32 AVanguardVehicleBase::TryBoardPawn(APawn* Candidate, bool bPreferDriver)
{
    if (!Candidate || bDestroyed)
    {
        return INDEX_NONE;
    }

    auto AssignSeat = [this, Candidate](int32 Idx) -> int32
    {
        Seats[Idx].Occupant = Candidate;
        Candidate->AttachToActor(this, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
        Candidate->SetActorRelativeLocation(Seats[Idx].LocalOffsetCm);
        return Idx;
    };

    if (bPreferDriver && Seats.Num() > 0 && !Seats[0].Occupant.IsValid())
    {
        return AssignSeat(0);
    }
    for (int32 Idx = 0; Idx < Seats.Num(); ++Idx)
    {
        if (!Seats[Idx].Occupant.IsValid())
        {
            return AssignSeat(Idx);
        }
    }
    return INDEX_NONE;
}

bool AVanguardVehicleBase::DisembarkPawn(APawn* Occupant, FVector& OutSafeExitLocationCm)
{
    for (int32 Idx = 0; Idx < Seats.Num(); ++Idx)
    {
        if (Seats[Idx].Occupant.Get() == Occupant)
        {
            Seats[Idx].Occupant = nullptr;
            const float SideSign = (Idx % 2 == 0) ? -1.0f : 1.0f;
            OutSafeExitLocationCm = GetActorLocation() + GetActorRightVector() * (SideSign * 260.0f) + FVector(0.0f, 0.0f, 40.0f);
            if (Occupant)
            {
                Occupant->DetachFromActor(FDetachmentTransformRules::KeepWorldTransform);
                Occupant->SetActorLocation(OutSafeExitLocationCm);
            }
            return true;
        }
    }
    return false;
}

void AVanguardVehicleBase::EjectAllOccupants()
{
    for (FVanguardVehicleSeat& Seat : Seats)
    {
        if (APawn* P = Seat.Occupant.Get())
        {
            FVector ExitPos;
            DisembarkPawn(P, ExitPos);
        }
    }
}

bool AVanguardVehicleBase::ApplyVehicleBallisticDamage(
    float RawDamage,
    EVanguardVehicleCoverMaterial HitMaterial,
    float& OutTransmittedCoverMultiplier)
{
    if (bDestroyed || RawDamage <= 0.0f)
    {
        OutTransmittedCoverMultiplier = 1.0f;
        return false;
    }

    switch (HitMaterial)
    {
    case EVanguardVehicleCoverMaterial::SolidArmor: OutTransmittedCoverMultiplier = 0.22f; break;
    case EVanguardVehicleCoverMaterial::CargoBed:   OutTransmittedCoverMultiplier = 0.36f; break;
    case EVanguardVehicleCoverMaterial::Canvas:     OutTransmittedCoverMultiplier = 0.84f; break;
    case EVanguardVehicleCoverMaterial::Tire:       OutTransmittedCoverMultiplier = 0.42f; break;
    case EVanguardVehicleCoverMaterial::Glass:
        OutTransmittedCoverMultiplier = bGlassIntact ? 0.65f : 0.96f;
        if (RawDamage >= 40.0f) bGlassIntact = false;
        break;
    }

    CurrentHealth = FMath::Max(0.0f, CurrentHealth - RawDamage);
    if (CurrentHealth <= 0.0f)
    {
        bDestroyed = true;
        EjectAllOccupants();
        return true;
    }
    return false;
}

int32 AVanguardVehicleBase::CountGroundedWheels(float SuspensionRayLengthCm) const
{
    const UWorld* World = GetWorld();
    if (!World)
    {
        return 0;
    }

    const TArray<FVector> WheelOffsets = {
        FVector(190.0f, -105.0f, 40.0f),
        FVector(190.0f,  105.0f, 40.0f),
        FVector(-190.0f,-105.0f, 40.0f),
        FVector(-190.0f, 105.0f, 40.0f)
    };

    int32 Grounded = 0;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(VehicleWheelGround), false, this);
    for (const FVector& LocalOff : WheelOffsets)
    {
        const FVector Start = GetActorTransform().TransformPosition(LocalOff);
        const FVector End = Start - FVector(0.0f, 0.0f, SuspensionRayLengthCm);
        FHitResult Hit;
        if (World->LineTraceSingleByChannel(Hit, Start, End, ECC_Visibility, Params))
        {
            Grounded++;
        }
    }
    return Grounded;
}
