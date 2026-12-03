#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "VanguardGraphicsSubsystem.generated.h"

UENUM(BlueprintType)
enum class EVanguardGraphicsQualityTier : uint8
{
    Low           UMETA(DisplayName = "PC Low"),
    Medium        UMETA(DisplayName = "PC Medium"),
    High          UMETA(DisplayName = "PC High (Lumen + Nanite + VSM)"),
    Ultra         UMETA(DisplayName = "PC Ultra (Max Photorealism)"),
    AndroidMobile UMETA(DisplayName = "Android Scalable Mobile")
};

USTRUCT(BlueprintType)
struct VANGUARDCORE_API FVanguardFrameMetrics
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly, Category = "Profiling")
    float FrameTimeMs = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Profiling")
    float GameThreadMs = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Profiling")
    float RenderThreadMs = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Profiling")
    float GpuTimeMs = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Profiling")
    float EstimatedFps = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Profiling")
    float TexturePoolMb = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Profiling")
    EVanguardGraphicsQualityTier ActiveTier = EVanguardGraphicsQualityTier::High;
};

/**
 * Phase 3 Graphics Architecture & Performance Profiling Subsystem.
 * Controls calibrated PC SM6 graphics (Lumen GI/Reflections, Nanite, Virtual Shadow Maps,
 * TSR, Foliage Density, Texture Streaming) and enforces strict Mobile Vulkan separation on Android.
 */
UCLASS()
class VANGUARDCORE_API UVanguardGraphicsSubsystem : public UGameInstanceSubsystem
{
    GENERATED_BODY()

public:
    virtual void Initialize(FSubsystemCollectionBase& Collection) override;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Graphics")
    void ApplyGraphicsQualityTier(EVanguardGraphicsQualityTier Tier);

    UFUNCTION(BlueprintPure, Category = "Vanguard|Graphics")
    EVanguardGraphicsQualityTier GetActiveQualityTier() const { return ActiveTier; }

    /** Captures live CPU/Render/GPU frame timings & VRAM pool telemetry for Unreal Insights / CSV logging. */
    UFUNCTION(BlueprintCallable, Category = "Vanguard|Profiling")
    FVanguardFrameMetrics CaptureFrameMetrics() const;

    /** Appends a profiling row to Saved/Profiling/VanguardPerfLog.csv for benchmark verification. */
    UFUNCTION(BlueprintCallable, Category = "Vanguard|Profiling")
    bool AppendMetricsToBenchmarkCsv(const FString& Label, const FVanguardFrameMetrics& Metrics) const;

private:
    EVanguardGraphicsQualityTier ActiveTier = EVanguardGraphicsQualityTier::High;

    static void SetIntCVar(const TCHAR* Name, int32 Value);
    static void SetFloatCVar(const TCHAR* Name, float Value);
};
