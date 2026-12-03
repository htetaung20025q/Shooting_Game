#include "VanguardGraphicsSubsystem.h"
#include "VanguardGameInstance.h"
#include "HAL/IConsoleManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "RenderCore.h"
#include "RHI.h"

void UVanguardGraphicsSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);

    if (UVanguardGameInstance::IsMobilePlatform())
    {
        ApplyGraphicsQualityTier(EVanguardGraphicsQualityTier::AndroidMobile);
    }
    else
    {
        ApplyGraphicsQualityTier(EVanguardGraphicsQualityTier::High);
    }
}

void UVanguardGraphicsSubsystem::SetIntCVar(const TCHAR* Name, int32 Value)
{
    if (IConsoleVariable* Var = IConsoleManager::Get().FindConsoleVariable(Name))
    {
        Var->Set(Value, ECVF_SetByGameSetting);
    }
}

void UVanguardGraphicsSubsystem::SetFloatCVar(const TCHAR* Name, float Value)
{
    if (IConsoleVariable* Var = IConsoleManager::Get().FindConsoleVariable(Name))
    {
        Var->Set(Value, ECVF_SetByGameSetting);
    }
}

void UVanguardGraphicsSubsystem::ApplyGraphicsQualityTier(EVanguardGraphicsQualityTier Tier)
{
    // Safety guard: never allow desktop Lumen/Nanite/VSM profiles on Android mobile hardware
    if (UVanguardGameInstance::IsMobilePlatform())
    {
        Tier = EVanguardGraphicsQualityTier::AndroidMobile;
    }

    ActiveTier = Tier;

    switch (Tier)
    {
    case EVanguardGraphicsQualityTier::AndroidMobile:
        SetIntCVar(TEXT("r.DynamicGlobalIlluminationMethod"), 0);
        SetIntCVar(TEXT("r.ReflectionMethod"), 0);
        SetIntCVar(TEXT("r.Shadow.Virtual.Enable"), 0);
        SetIntCVar(TEXT("r.Nanite"), 0);
        SetIntCVar(TEXT("r.VolumetricCloud"), 0);
        SetIntCVar(TEXT("r.VolumetricFog"), 0);
        SetIntCVar(TEXT("r.Streaming.PoolSize"), 768);
        SetFloatCVar(TEXT("r.ViewDistanceScale"), 0.65f);
        SetFloatCVar(TEXT("foliage.DensityScale"), 0.35f);
        SetFloatCVar(TEXT("r.ScreenPercentage"), 80.0f);
        break;

    case EVanguardGraphicsQualityTier::Low:
        // PC Low: disables Lumen/VSM for integrated/entry GPUs while preserving crisp geometry
        SetIntCVar(TEXT("r.DynamicGlobalIlluminationMethod"), 0);
        SetIntCVar(TEXT("r.ReflectionMethod"), 2); // SSR fallback
        SetIntCVar(TEXT("r.Shadow.Virtual.Enable"), 0);
        SetIntCVar(TEXT("r.VolumetricCloud"), 0);
        SetIntCVar(TEXT("r.VolumetricFog"), 0);
        SetIntCVar(TEXT("r.Streaming.PoolSize"), 1536);
        SetFloatCVar(TEXT("r.ViewDistanceScale"), 0.75f);
        SetFloatCVar(TEXT("foliage.DensityScale"), 0.45f);
        SetFloatCVar(TEXT("r.ScreenPercentage"), 80.0f);
        break;

    case EVanguardGraphicsQualityTier::Medium:
        // PC Medium: Lumen Software GI + VSM with balanced TSR upscaling
        SetIntCVar(TEXT("r.DynamicGlobalIlluminationMethod"), 1);
        SetIntCVar(TEXT("r.ReflectionMethod"), 1);
        SetIntCVar(TEXT("r.Shadow.Virtual.Enable"), 1);
        SetIntCVar(TEXT("r.Lumen.Reflections.Allow"), 1);
        SetIntCVar(TEXT("r.VolumetricCloud"), 1);
        SetIntCVar(TEXT("r.VolumetricFog"), 0);
        SetIntCVar(TEXT("r.Streaming.PoolSize"), 2048);
        SetFloatCVar(TEXT("r.ViewDistanceScale"), 0.95f);
        SetFloatCVar(TEXT("foliage.DensityScale"), 0.70f);
        SetFloatCVar(TEXT("r.ScreenPercentage"), 85.0f);
        break;

    case EVanguardGraphicsQualityTier::High:
        // PC Primary Target: Full Lumen GI + Reflections, Nanite, VSM, Volumetric Clouds/Fog, 100% TSR
        SetIntCVar(TEXT("r.DynamicGlobalIlluminationMethod"), 1);
        SetIntCVar(TEXT("r.ReflectionMethod"), 1);
        SetIntCVar(TEXT("r.Shadow.Virtual.Enable"), 1);
        SetIntCVar(TEXT("r.Nanite"), 1);
        SetIntCVar(TEXT("r.Lumen.Reflections.Allow"), 1);
        SetIntCVar(TEXT("r.VolumetricCloud"), 1);
        SetIntCVar(TEXT("r.VolumetricFog"), 1);
        SetIntCVar(TEXT("r.Streaming.PoolSize"), 3072);
        SetFloatCVar(TEXT("r.ViewDistanceScale"), 1.15f);
        SetFloatCVar(TEXT("foliage.DensityScale"), 0.95f);
        SetFloatCVar(TEXT("r.ScreenPercentage"), 100.0f);
        break;

    case EVanguardGraphicsQualityTier::Ultra:
        // PC Ultra: Extended view distance, max foliage & streaming pool (profiled for >=60 FPS high-end GPU)
        SetIntCVar(TEXT("r.DynamicGlobalIlluminationMethod"), 1);
        SetIntCVar(TEXT("r.ReflectionMethod"), 1);
        SetIntCVar(TEXT("r.Shadow.Virtual.Enable"), 1);
        SetIntCVar(TEXT("r.Nanite"), 1);
        SetIntCVar(TEXT("r.Lumen.Reflections.Allow"), 1);
        SetIntCVar(TEXT("r.VolumetricCloud"), 1);
        SetIntCVar(TEXT("r.VolumetricFog"), 1);
        SetIntCVar(TEXT("r.Streaming.PoolSize"), 4096);
        SetFloatCVar(TEXT("r.ViewDistanceScale"), 1.40f);
        SetFloatCVar(TEXT("foliage.DensityScale"), 1.0f);
        SetFloatCVar(TEXT("r.ScreenPercentage"), 100.0f);
        break;
    }
}

FVanguardFrameMetrics UVanguardGraphicsSubsystem::CaptureFrameMetrics() const
{
    FVanguardFrameMetrics Out;
    Out.ActiveTier = ActiveTier;

    const float GameMs = FPlatformTime::ToMilliseconds(GGameThreadTime);
    const float RenderMs = FPlatformTime::ToMilliseconds(GRenderThreadTime);
    const float GpuMs = FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles(0));
    const float FrameMs = FMath::Max3(GameMs, RenderMs, FMath::Max(GpuMs, 0.01f));

    Out.GameThreadMs = GameMs;
    Out.RenderThreadMs = RenderMs;
    Out.GpuTimeMs = GpuMs;
    Out.FrameTimeMs = FrameMs;
    Out.EstimatedFps = FrameMs > 0.01f ? (1000.0f / FrameMs) : 0.0f;

    if (const IConsoleVariable* PoolVar = IConsoleManager::Get().FindConsoleVariable(TEXT("r.Streaming.PoolSize")))
    {
        Out.TexturePoolMb = static_cast<float>(PoolVar->GetInt());
    }
    return Out;
}

bool UVanguardGraphicsSubsystem::AppendMetricsToBenchmarkCsv(
    const FString& Label,
    const FVanguardFrameMetrics& Metrics) const
{
    const FString DirPath = FPaths::ProjectSavedDir() / TEXT("Profiling");
    IFileManager::Get().MakeDirectory(*DirPath, true);
    const FString FilePath = DirPath / TEXT("VanguardPerfLog.csv");

    FString Content;
    if (!FPaths::FileExists(FilePath))
    {
        Content += TEXT("Label,Tier,FPS,FrameMs,GameMs,RenderMs,GpuMs,TexturePoolMB\n");
    }
    Content += FString::Printf(
        TEXT("%s,%d,%.1f,%.2f,%.2f,%.2f,%.2f,%.0f\n"),
        *Label.Replace(TEXT(","), TEXT("_")),
        static_cast<int32>(Metrics.ActiveTier),
        Metrics.EstimatedFps,
        Metrics.FrameTimeMs,
        Metrics.GameThreadMs,
        Metrics.RenderThreadMs,
        Metrics.GpuTimeMs,
        Metrics.TexturePoolMb
    );
    return FFileHelper::SaveStringToFile(
        Content,
        *FilePath,
        FFileHelper::EEncodingOptions::AutoDetect,
        &IFileManager::Get(),
        FILEWRITE_Append
    );
}
