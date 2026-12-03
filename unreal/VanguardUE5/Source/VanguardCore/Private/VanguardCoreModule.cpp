#include "VanguardGameInstance.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_PRIMARY_GAME_MODULE(FDefaultGameModuleImpl, VanguardCore, "VanguardCore");

bool UVanguardGameInstance::IsMobilePlatform()
{
#if PLATFORM_ANDROID || PLATFORM_IOS
    return true;
#else
    return false;
#endif
}

AVanguardGameModeBase::AVanguardGameModeBase()
{
}
