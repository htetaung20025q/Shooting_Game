using UnrealBuildTool;
using System.Collections.Generic;

public class VanguardUE5Target : TargetRules
{
    public VanguardUE5Target(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Game;
        DefaultBuildSettings = BuildSettingsVersion.V5;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_4;
        CppStandard = CppStandardVersion.Cpp20;

        ExtraModuleNames.AddRange(new string[]
        {
            "VanguardCore",
            "VanguardAudio",
            "VanguardNetworking",
            "VanguardWorld",
            "VanguardWeapons",
            "VanguardVehicles",
            "VanguardCharacters",
            "VanguardAI",
            "VanguardUI"
        });
    }
}
