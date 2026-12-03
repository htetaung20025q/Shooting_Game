using UnrealBuildTool;

public class VanguardVehicles : ModuleRules
{
    public VanguardVehicles(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

        PublicDependencyModuleNames.AddRange(new string[]
        {
            "Core",
            "CoreUObject",
            "Engine",
            "ChaosVehicles",
            "VanguardCore",
            "VanguardAudio"
        });
    }
}
