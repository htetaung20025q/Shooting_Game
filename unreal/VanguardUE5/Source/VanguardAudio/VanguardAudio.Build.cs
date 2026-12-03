using UnrealBuildTool;

public class VanguardAudio : ModuleRules
{
    public VanguardAudio(ReadOnlyTargetRules Target) : base(Target)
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
