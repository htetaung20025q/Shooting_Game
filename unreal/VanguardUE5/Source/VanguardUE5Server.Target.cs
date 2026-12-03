using UnrealBuildTool;
using System.Collections.Generic;

public class VanguardUE5ServerTarget : TargetRules
{
    public VanguardUE5ServerTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Server;
        DefaultBuildSettings = BuildSettingsVersion.V5;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_4;
        CppStandard = CppStandardVersion.Cpp20;
        bUseLoggingInShipping = true;

        ExtraModuleNames.AddRange(new string[]
        {
            "VanguardCore",
            "VanguardNetworking",
            "VanguardWorld",
            "VanguardWeapons",
            "VanguardVehicles",
            "VanguardCharacters",
            "VanguardAI"
        });
    }
}
