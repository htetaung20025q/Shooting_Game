#include "VanguardMobilePerformanceSubsystem.h"
#include "VanguardGameInstance.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformMemory.h"

void UVanguardMobilePerformanceSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);

    if (!UVanguardGameInstance::IsMobilePlatform())
    {
        return;
    }

    // Auto-select initial Android tier from physical RAM capacity
    const FPlatformMemoryConstants& MemConst = FPlatformMemory::GetConstants();
    const double TotalGb = static_cast<double>(MemConst.TotalPhysical) / (1024.0 * 1024.0 * 1024.0);
    if (TotalGb >= 7.5)
    {
        ApplyAndroidTier(EVanguardAndroidTier::AndroidHigh);
    }
    else if (TotalGb >= 5.0)
    {
        ApplyAndroidTier(EVanguardAndroidTier::AndroidMid);
    }
    else
    {
        ApplyAndroidTier(EVanguardAndroidTier::AndroidLow);
    }
}

void UVanguardMobilePerformanceSubsystem::ApplyMobileSafetyCVars(
    float ScaleFactor,
    int32 TexturePoolMb,
    int32 ShadowCascades,
    int32 ShadowRes,
    float FoliageScale,
    float ViewDistScale,
    int32 MaxFps)
{
    auto SetInt = [](const TCHAR* Name, int32 Val)
    {
        if (IConsoleVariable* Var = IConsoleManager::Get().FindConsoleVariable(Name))
        {
            Var->Set(Val, ECVF_SetByDeviceProfile);
        }
    };
    auto SetFloat = [](const TCHAR* Name, float Val)
    {
        if (IConsoleVariable* Var = IConsoleManager::Get().FindConsoleVariable(Name))
        {
            Var->Set(Val, ECVF_SetByDeviceProfile);
        }
    };

    // Strict guard: never run desktop Lumen, Nanite, VSM, or Volumetric Fog on mobile GPUs
    SetInt(TEXT("r.DynamicGlobalIlluminationMethod"), 0);
    SetInt(TEXT("r.ReflectionMethod"), 0);
    SetInt(TEXT("r.Shadow.Virtual.Enable"), 0);
    SetInt(TEXT("r.Nanite"), 0);
    SetInt(TEXT("r.VolumetricCloud"), 0);
    SetInt(TEXT("r.VolumetricFog"), 0);

    SetFloat(TEXT("r.MobileContentScaleFactor"), FMath::Clamp(ScaleFactor, 0.55f, 1.0f));
    SetInt(TEXT("r.Streaming.PoolSize"), FMath::Clamp(TexturePoolMb, 384, 1280));
    SetInt(TEXT("r.Shadow.CSM.MaxCascades"), FMath::Clamp(ShadowCascades, 1, 2));
    SetInt(TEXT("r.Shadow.MaxCSMResolution"), FMath::Clamp(ShadowRes, 512, 1536));
    SetFloat(TEXT("foliage.DensityScale"), FMath::Clamp(FoliageScale, 0.15f, 0.65f));
    SetFloat(TEXT("r.ViewDistanceScale"), FMath::Clamp(ViewDistScale, 0.45f, 0.88f));
    SetInt(TEXT("t.MaxFPS"), FMath::Clamp(MaxFps, 30, 60));
}

void UVanguardMobilePerformanceSubsystem::ApplyAndroidTier(EVanguardAndroidTier Tier)
{
    LastSnapshot.ActiveTier = Tier;
    switch (Tier)
    {
    case EVanguardAndroidTier::AndroidLow:
        LastSnapshot.CurrentScaleFactor = 0.68f;
        LastSnapshot.TargetMaxFps = 30;
        ApplyMobileSafetyCVars(0.68f, 512, 1, 512, 0.18f, 0.50f, 30);
        break;
    case EVanguardAndroidTier::AndroidMid:
        LastSnapshot.CurrentScaleFactor = 0.80f;
        LastSnapshot.TargetMaxFps = 45;
        ApplyMobileSafetyCVars(0.80f, 768, 2, 1024, 0.35f, 0.68f, 45);
        break;
    case EVanguardAndroidTier::AndroidHigh:
        LastSnapshot.CurrentScaleFactor = 0.92f;
        LastSnapshot.TargetMaxFps = 60;
        ApplyMobileSafetyCVars(0.92f, 1024, 2, 1536, 0.55f, 0.82f, 60);
        break;
    }
}

FVanguardMobileHealthSnapshot UVanguardMobilePerformanceSubsystem::EvaluateThermalAndMemoryBudget(
    EVanguardThermalSeverity ReportedThermal)
{
    const FPlatformMemoryStats Stats = FPlatformMemory::GetStats();
    LastSnapshot.UsedPhysicalRamMb = static_cast<float>(Stats.UsedPhysical) / (1024.0f * 1024.0f);
    LastSnapshot.AvailablePhysicalRamMb = static_cast<float>(Stats.AvailablePhysical) / (1024.0f * 1024.0f);
    LastSnapshot.ThermalState = ReportedThermal;

    if (!UVanguardGameInstance::IsMobilePlatform())
    {
        return LastSnapshot;
    }

    // Step down gracefully under thermal or low-RAM (< 450 MB free) pressure
    const bool bLowMemory = LastSnapshot.AvailablePhysicalRamMb > 1.0f && LastSnapshot.AvailablePhysicalRamMb < 450.0f;
    if (ReportedThermal == EVanguardThermalSeverity::Critical || bLowMemory)
    {
        LastSnapshot.ActiveTier = EVanguardAndroidTier::AndroidLow;
        LastSnapshot.CurrentScaleFactor = 0.60f;
        LastSnapshot.TargetMaxFps = 30;
        ApplyMobileSafetyCVars(0.60f, 448, 1, 512, 0.15f, 0.45f, 30);
    }
    else if (ReportedThermal == EVanguardThermalSeverity::Serious && LastSnapshot.ActiveTier == EVanguardAndroidTier::AndroidHigh)
    {
        ApplyAndroidTier(EVanguardAndroidTier::AndroidMid);
    }

    return LastSnapshot;
}
