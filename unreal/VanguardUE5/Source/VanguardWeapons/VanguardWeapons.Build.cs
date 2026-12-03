using UnrealBuildTool;

public class VanguardWeapons : ModuleRules
{
    public VanguardWeapons(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

        PublicDependencyModuleNames.AddRange(new string[]
        {
            "Core",
            "CoreUObject",
            "Engine",
            "VanguardCore",
            "VanguardAudio"
        });
    }
}
