#pragma once

#include "CoreMinimal.h"
#include "Blueprint/UserWidget.h"
#include "VanguardTypes.h"
#include "VanguardWeaponComponent.h"
#include "VanguardHudWidget.generated.h"

/**
 * C++ Base Class for the VANGUARD Tactical HUD (UMG / CommonUI):
 * Exposes live Myanmar road name, health/ammo/slots [1-4], FIM-92 Stinger target-lock state,
 * and automatic Mobile Touch HUD visibility on Android devices.
 */
UCLASS(Abstract, Blueprintable)
class VANGUARDUI_API UVanguardHudWidget : public UUserWidget
{
    GENERATED_BODY()

public:
    UFUNCTION(BlueprintImplementableEvent, Category = "Vanguard|HUD")
    void OnTargetLockUpdated(const FVanguardTargetLockState& LockState);

    UFUNCTION(BlueprintImplementableEvent, Category = "Vanguard|HUD")
    void OnBagoStreetNameUpdated(const FString& RoadNameEn, const FString& RoadNameMm);

    UFUNCTION(BlueprintPure, Category = "Vanguard|HUD")
    static bool ShouldShowMobileTouchHud();
};
