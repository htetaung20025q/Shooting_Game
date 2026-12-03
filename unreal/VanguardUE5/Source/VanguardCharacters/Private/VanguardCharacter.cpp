#include "VanguardCharacter.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "VanguardWeaponComponent.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, VanguardCharacters);

AVanguardCharacter::AVanguardCharacter()
{
    PrimaryActorTick.bCanEverTick = true;
    bReplicates = true;

    GetCapsuleComponent()->InitCapsuleSize(34.0f, 88.0f); // 176cm standing height

    FirstPersonCamera = CreateDefaultSubobject<UCameraComponent>(TEXT("FirstPersonCamera"));
    FirstPersonCamera->SetupAttachment(GetCapsuleComponent());
    FirstPersonCamera->SetRelativeLocation(FVector(0.0f, 0.0f, 78.0f));
    FirstPersonCamera->bUsePawnControlRotation = true;
    FirstPersonCamera->SetFieldOfView(BaseFovDeg);

    WeaponComponent = CreateDefaultSubobject<UVanguardWeaponComponent>(TEXT("WeaponComponent"));

    if (UCharacterMovementComponent* MoveComp = GetCharacterMovement())
    {
        MoveComp->GetNavAgentPropertiesRef().bCanCrouch = true;
        MoveComp->MaxWalkSpeed = 480.0f;        // 4.8 m/s walk
        MoveComp->MaxWalkSpeedCrouched = 270.0f; // 2.7 m/s crouch
        MoveComp->JumpZVelocity = 520.0f;
        MoveComp->AirControl = 0.25f;
    }
}

void AVanguardCharacter::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    if (!bIsAlive)
    {
        return;
    }
    UpdateStaminaAndSpeed(DeltaTime);
    UpdateHealChannel(DeltaTime);
    UpdateCameraFovAndRecoil(DeltaTime);
}

void AVanguardCharacter::MoveInput(float RightAxis, float ForwardAxis, bool bWantsSprint)
{
    if (!bIsAlive || MountedVehicle.IsValid())
    {
        return;
    }

    bSprintRequested = bWantsSprint && ForwardAxis > 0.25f && !bIsAimingDownSights && CurrentStance == EVanguardStance::Stand;
    if (bSprintRequested && bIsHealing)
    {
        CancelFieldMedkitHeal();
    }

    const FRotator ControlRot = GetControlRotation();
    const FRotator YawRot(0.0f, ControlRot.Yaw, 0.0f);
    const FVector ForwardDir = FRotationMatrix(YawRot).GetUnitAxis(EAxis::X);
    const FVector RightDir = FRotationMatrix(YawRot).GetUnitAxis(EAxis::Y);

    AddMovementInput(ForwardDir, FMath::Clamp(ForwardAxis, -1.0f, 1.0f));
    AddMovementInput(RightDir, FMath::Clamp(RightAxis, -1.0f, 1.0f));
}

void AVanguardCharacter::LookInput(float YawDelta, float PitchDelta)
{
    if (!bIsAlive)
    {
        return;
    }
    const float AdsSensScale = bIsAimingDownSights ? 0.52f : 1.0f;
    AddControllerYawInput(YawDelta * AdsSensScale);
    AddControllerPitchInput(PitchDelta * AdsSensScale);
}

void AVanguardCharacter::SetAimDownSights(bool bNewAds)
{
    bIsAimingDownSights = bNewAds && bIsAlive && !MountedVehicle.IsValid();
    if (bIsAimingDownSights)
    {
        bSprintRequested = false;
    }
}

void AVanguardCharacter::ApplyWeaponRecoilKick(float PitchDeg, float YawDeg)
{
    PendingRecoilPitch += PitchDeg;
    PendingRecoilYaw += FMath::FRandRange(-YawDeg, YawDeg);
    AddControllerPitchInput(-PitchDeg * 0.65f);
    AddControllerYawInput(PendingRecoilYaw * 0.35f);
}

bool AVanguardCharacter::HasOverheadClearance(float TargetFullHeightCm) const
{
    const UWorld* World = GetWorld();
    if (!World)
    {
        return true;
    }

    const float CurHalfHeight = GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
    const FVector FeetPos = GetActorLocation() - FVector(0.0f, 0.0f, CurHalfHeight);
    const FVector EndPos = FeetPos + FVector(0.0f, 0.0f, TargetFullHeightCm);

    FCollisionQueryParams Params(SCENE_QUERY_STAT(VanguardOverheadCheck), false, this);
    FHitResult Hit;
    return !World->SweepSingleByChannel(
        Hit,
        FeetPos + FVector(0.0f, 0.0f, 36.0f),
        EndPos - FVector(0.0f, 0.0f, 34.0f),
        FQuat::Identity,
        ECC_Visibility,
        FCollisionShape::MakeSphere(30.0f),
        Params
    );
}

bool AVanguardCharacter::RequestStanceChange(EVanguardStance DesiredStance)
{
    const float TargetHeightCm =
        DesiredStance == EVanguardStance::Prone ? 78.0f :
        DesiredStance == EVanguardStance::Crouch ? 120.0f : 176.0f;

    const float CurrentHeightCm = GetCapsuleComponent()->GetScaledCapsuleHalfHeight() * 2.0f;
    if (TargetHeightCm > CurrentHeightCm + 5.0f && !HasOverheadClearance(TargetHeightCm))
    {
        return false;
    }

    CurrentStance = DesiredStance;
    GetCapsuleComponent()->SetCapsuleHalfHeight(TargetHeightCm * 0.5f, true);
    if (FirstPersonCamera)
    {
        const float EyeOffsetZ =
            DesiredStance == EVanguardStance::Prone ? 18.0f :
            DesiredStance == EVanguardStance::Crouch ? 44.0f : 78.0f;
        FirstPersonCamera->SetRelativeLocation(FVector(0.0f, 0.0f, EyeOffsetZ));
    }
    return true;
}

float AVanguardCharacter::ApplyZonedDamage(
    float BaseDamage,
    EVanguardHitZone Zone,
    float HeadMult,
    float LimbMult,
    AActor* DamageCauser)
{
    if (!bIsAlive || BaseDamage <= 0.0f)
    {
        return 0.0f;
    }

    const float ZoneMult =
        Zone == EVanguardHitZone::Head ? HeadMult :
        Zone == EVanguardHitZone::Limb ? LimbMult : 1.0f;

    const float FinalDamage = FMath::Max(1.0f, BaseDamage * ZoneMult);
    Health = FMath::Clamp(Health - FinalDamage, 0.0f, MaxHealth);
    OnHealthChanged.Broadcast(Health, MaxHealth);

    if (Health <= 0.0f)
    {
        bIsAlive = false;
        CancelFieldMedkitHeal();
        OnEliminated.Broadcast(DamageCauser);
    }
    return FinalDamage;
}

bool AVanguardCharacter::StartFieldMedkitHeal()
{
    if (!bIsAlive || bIsHealing || MedkitsRemaining <= 0 || Health >= MaxHealth - 0.5f)
    {
        return false;
    }
    bIsHealing = true;
    HealElapsedSec = 0.0f;
    HealProgress01 = 0.0f;
    return true;
}

void AVanguardCharacter::CancelFieldMedkitHeal()
{
    bIsHealing = false;
    HealElapsedSec = 0.0f;
    HealProgress01 = 0.0f;
}

void AVanguardCharacter::UpdateStaminaAndSpeed(float DeltaTime)
{
    UCharacterMovementComponent* MoveComp = GetCharacterMovement();
    if (!MoveComp)
    {
        return;
    }

    const bool bMoving = GetVelocity().SizeSquared2D() > 100.0f;
    const bool bSprinting = bSprintRequested && bMoving && Stamina > 6.0f && CurrentStance == EVanguardStance::Stand;

    if (bSprinting)
    {
        Stamina = FMath::Max(0.0f, Stamina - 22.0f * DeltaTime);
        CurrentStance = EVanguardStance::Sprint;
    }
    else
    {
        Stamina = FMath::Min(100.0f, Stamina + 16.0f * DeltaTime);
        if (CurrentStance == EVanguardStance::Sprint)
        {
            CurrentStance = EVanguardStance::Stand;
        }
    }

    float TargetSpeedCm = 480.0f;
    if (CurrentStance == EVanguardStance::Sprint) TargetSpeedCm = 740.0f;
    else if (CurrentStance == EVanguardStance::Crouch) TargetSpeedCm = 270.0f;
    else if (CurrentStance == EVanguardStance::Prone) TargetSpeedCm = 145.0f;
    if (bIsAimingDownSights) TargetSpeedCm *= 0.65f;

    MoveComp->MaxWalkSpeed = TargetSpeedCm;
}

void AVanguardCharacter::UpdateHealChannel(float DeltaTime)
{
    if (!bIsHealing)
    {
        return;
    }
    HealElapsedSec += DeltaTime;
    HealProgress01 = FMath::Clamp(HealElapsedSec / HealChannelDurationSec, 0.0f, 1.0f);
    if (HealElapsedSec >= HealChannelDurationSec)
    {
        bIsHealing = false;
        HealElapsedSec = 0.0f;
        HealProgress01 = 0.0f;
        MedkitsRemaining = FMath::Max(0, MedkitsRemaining - 1);
        Health = FMath::Clamp(Health + HealAmountHp, 0.0f, MaxHealth);
        OnHealthChanged.Broadcast(Health, MaxHealth);
    }
}

void AVanguardCharacter::UpdateCameraFovAndRecoil(float DeltaTime)
{
    const float TargetFov = bIsAimingDownSights ? 54.0f : BaseFovDeg;
    CurrentFovDeg = FMath::FInterpTo(CurrentFovDeg, TargetFov, DeltaTime, 13.0f);
    if (FirstPersonCamera)
    {
        FirstPersonCamera->SetFieldOfView(CurrentFovDeg);
    }

    PendingRecoilPitch = FMath::FInterpTo(PendingRecoilPitch, 0.0f, DeltaTime, 10.0f);
    PendingRecoilYaw = FMath::FInterpTo(PendingRecoilYaw, 0.0f, DeltaTime, 10.0f);
}
