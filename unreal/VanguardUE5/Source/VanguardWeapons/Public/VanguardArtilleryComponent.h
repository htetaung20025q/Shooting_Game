#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "VanguardArtilleryComponent.generated.h"

UENUM(BlueprintType)
enum class EVanguardMortarPrepareStage : uint8
{
    Stowed       UMETA(DisplayName = "Stowed"),
    BaseplateSet UMETA(DisplayName = "Deploying Baseplate"),
    BarrelLocked UMETA(DisplayName = "Locking Tube & Bipod"),
    Ready        UMETA(DisplayName = "Deployed & Ready")
};

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnVanguardArtilleryShellImpact, const FVector&, ImpactLocationCm);

/**
 * Position 4 — 120mm Heavy Mortar Artillery Component:
 * - 3-stage 1.4s prepare sequence (BaseplateSlam -> BarrelLock -> Ready)
 * - Direct crosshair fire OR Tactical Map [M] pin targeting
 * - 4 salvos x 3 staggered 120mm HE shells (18s cooldown, 13.5m blast radius, 185 max damage)
 */
UCLASS(ClassGroup=(Vanguard), meta=(BlueprintSpawnableComponent))
class VANGUARDWEAPONS_API UVanguardArtilleryComponent : public UActorComponent
{
    GENERATED_BODY()

public:
    UVanguardArtilleryComponent();

    virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Artillery")
    EVanguardMortarPrepareStage PrepareStage = EVanguardMortarPrepareStage::Stowed;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Artillery")
    float PrepareProgress01 = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Artillery")
    int32 SalvosRemaining = 4;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Artillery")
    float CooldownRemainingSec = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Artillery")
    bool bHasPinnedTarget = false;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Artillery")
    FVector PinnedTargetCm = FVector::ZeroVector;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Artillery")
    FOnVanguardArtilleryShellImpact OnShellImpact;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Artillery")
    void BeginDeployMortar();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Artillery")
    void StowMortar();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Artillery")
    void PinTargetLocation(const FVector& WorldLocationCm, float MapHalfBoundsMeters = 1080.0f);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Artillery")
    bool FireArtillerySalvo(const FVector& TargetLocationCm);

private:
    struct FPendingShell
    {
        FVector TargetCm = FVector::ZeroVector;
        float RemainingSec = 0.0f;
    };

    static constexpr float PrepareDurationSec = 1.4f;
    static constexpr float CooldownDurationSec = 18.0f;
    static constexpr float BlastRadiusCm = 1350.0f;
    static constexpr float MaxBlastDamage = 185.0f;

    float PrepareElapsedSec = 0.0f;
    TArray<FPendingShell> PendingShells;
};
