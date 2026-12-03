#pragma once

#include "CoreMinimal.h"
#include "Blueprint/UserWidget.h"
#include "VanguardMobileTouchWidget.generated.h"

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FOnVanguardTouchMoveAxis, float, AnalogX, float, AnalogZ);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FOnVanguardTouchLookDelta, float, DeltaYaw, float, DeltaPitch);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnVanguardTouchAction, FName, ActionName);

/**
 * Phase 4 Android Touch Controls & Mobile HUD C++ Base Widget.
 * Mirrors VANGUARD's browser touch ergonomics:
 * - Left virtual thumbstick with auto-sprint threshold (AnalogZ <= -0.82)
 * - Right touch-drag aim look pad
 * - Dedicated buttons for Fire, ADS, Reload, Crouch/Prone, Slots [1-4] (incl. 120mm Mortar & Stinger),
 *   Tactical Map [M], Vehicle Board/Exit [E], Helicopter Ascend/Descend, and Squad Board [T].
 */
UCLASS(Abstract, Blueprintable)
class VANGUARDUI_API UVanguardMobileTouchWidget : public UUserWidget
{
    GENERATED_BODY()

public:
    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Touch")
    FOnVanguardTouchMoveAxis OnMoveAxisChanged;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Touch")
    FOnVanguardTouchLookDelta OnLookDelta;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Touch")
    FOnVanguardTouchAction OnTouchActionTriggered;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Touch")
    FVector2D CurrentMoveAxis = FVector2D::ZeroVector;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Touch")
    bool bAutoSprintActive = false;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Touch")
    void SubmitVirtualJoystick(float NormalizedX, float NormalizedZ);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Touch")
    void SubmitTouchLookDelta(float DeltaX, float DeltaY, float Sensitivity = 0.18f);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Touch")
    void TriggerTouchAction(FName ActionName);
};
