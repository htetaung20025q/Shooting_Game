using UnrealBuildTool;

public class VanguardCharacters : ModuleRules
{
    public VanguardCharacters(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

        PublicDependencyModuleNames.AddRange(new string[]
        {
            "Core",
            "CoreUObject",
            "Engine",
            "EnhancedInput",
            "VanguardCore",
            "VanguardWeapons",
            "VanguardVehicles"
        });
    }
}
