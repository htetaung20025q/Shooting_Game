using UnrealBuildTool;

public class VanguardUI : ModuleRules
{
    public VanguardUI(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

        PublicDependencyModuleNames.AddRange(new string[]
        {
            "Core",
            "CoreUObject",
            "Engine",
            "UMG",
            "Slate",
            "SlateCore",
            "CommonUI",
            "VanguardCore",
            "VanguardCharacters",
            "VanguardWeapons",
            "VanguardWorld"
        });
    }
}
