#include "VanguardHudWidget.h"
#include "VanguardGameInstance.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, VanguardUI);

bool UVanguardHudWidget::ShouldShowMobileTouchHud()
{
    return UVanguardGameInstance::IsMobilePlatform();
}
