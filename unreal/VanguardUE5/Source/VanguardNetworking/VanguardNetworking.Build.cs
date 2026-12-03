using UnrealBuildTool;

public class VanguardNetworking : ModuleRules
{
    public VanguardNetworking(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

        PublicDependencyModuleNames.AddRange(new string[]
        {
            "Core",
            "CoreUObject",
            "Engine",
            "HTTP",
            "Json",
            "JsonUtilities",
            "WebSockets",
            "VanguardCore"
        });
    }
}
