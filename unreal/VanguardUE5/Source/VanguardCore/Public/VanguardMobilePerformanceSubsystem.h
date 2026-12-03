#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "VanguardMobilePerformanceSubsystem.generated.h"

UENUM(BlueprintType)
enum class EVanguardAndroidTier : uint8
{
    AndroidLow  UMETA(DisplayName = "Android Low (30 FPS / 512MB Pool)"),
    AndroidMid  UMETA(DisplayName = "Android Mid (45 FPS / 768MB Pool)"),
    AndroidHigh UMETA(DisplayName = "Android High (60 FPS / 1024MB Pool)")
};

UENUM(BlueprintType)
enum class EVanguardThermalSeverity : uint8
{
    Nominal  UMETA(DisplayName = "Nominal"),
    Fair     UMETA(DisplayName = "Warm"),
    Serious  UMETA(DisplayName = "Hot (Throttle Scale)"),
    Critical UMETA(DisplayName = "Critical (Emergency Low)")
};

USTRUCT(BlueprintType)
struct VANGUARDCORE_API FVanguardMobileHealthSnapshot
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly, Category = "Mobile")
    EVanguardAndroidTier ActiveTier = EVanguardAndroidTier::AndroidMid;

    UPROPERTY(BlueprintReadOnly, Category = "Mobile")
    EVanguardThermalSeverity ThermalState = EVanguardThermalSeverity::Nominal;

    UPROPERTY(BlueprintReadOnly, Category = "Mobile")
    float UsedPhysicalRamMb = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Mobile")
    float AvailablePhysicalRamMb = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Mobile")
    float CurrentScaleFactor = 0.80f;

    UPROPERTY(BlueprintReadOnly, Category = "Mobile")
    int32 TargetMaxFps = 45;
};

/**
 * Phase 4 Android Memory, Thermal & Dynamic Resolution Scaling Subsystem.
 * Enforces mobile-only rendering budgets (zero desktop Lumen/Nanite/VSM),
 * steps down resolution/foliage/shadows smoothly under thermal pressure, and prevents OOM kills.
 */
UCLASS()
class VANGUARDCORE_API UVanguardMobilePerformanceSubsystem : public UGameInstanceSubsystem
{
    GENERATED_BODY()

public:
    virtual void Initialize(FSubsystemCollectionBase& Collection) override;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Mobile")
    void ApplyAndroidTier(EVanguardAndroidTier Tier);

    /** Call every 2-5 seconds on Android to adapt resolution/FPS if thermal or RAM pressure rises. */
    UFUNCTION(BlueprintCallable, Category = "Vanguard|Mobile")
    FVanguardMobileHealthSnapshot EvaluateThermalAndMemoryBudget(EVanguardThermalSeverity ReportedThermal);

    UFUNCTION(BlueprintPure, Category = "Vanguard|Mobile")
    FVanguardMobileHealthSnapshot GetLastHealthSnapshot() const { return LastSnapshot; }

private:
    FVanguardMobileHealthSnapshot LastSnapshot;

    static void ApplyMobileSafetyCVars(
        float ScaleFactor,
        int32 TexturePoolMb,
        int32 ShadowCascades,
        int32 ShadowRes,
        float FoliageScale,
        float ViewDistScale,
        int32 MaxFps
    );
};
