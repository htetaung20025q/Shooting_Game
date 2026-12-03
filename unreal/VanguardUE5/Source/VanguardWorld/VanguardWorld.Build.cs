using UnrealBuildTool;

public class VanguardWorld : ModuleRules
{
    public VanguardWorld(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

        PublicDependencyModuleNames.AddRange(new string[]
        {
            "Core",
            "CoreUObject",
            "Engine",
            "VanguardCore"
        });
    }
}
