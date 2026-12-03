using UnrealBuildTool;
using System.Collections.Generic;

public class VanguardUE5EditorTarget : TargetRules
{
    public VanguardUE5EditorTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Editor;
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
