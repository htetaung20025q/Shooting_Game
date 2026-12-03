using UnrealBuildTool;

public class VanguardAI : ModuleRules
{
    public VanguardAI(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

        PublicDependencyModuleNames.AddRange(new string[]
        {
            "Core",
            "CoreUObject",
            "Engine",
            "AIModule",
            "NavigationSystem",
            "VanguardCore",
            "VanguardCharacters",
            "VanguardVehicles",
            "VanguardWorld"
        });
    }
}
