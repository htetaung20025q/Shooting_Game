#include "VanguardMobileTouchWidget.h"

void UVanguardMobileTouchWidget::SubmitVirtualJoystick(float NormalizedX, float NormalizedZ)
{
    const float ClampedX = FMath::Clamp(NormalizedX, -1.0f, 1.0f);
    const float ClampedZ = FMath::Clamp(NormalizedZ, -1.0f, 1.0f);
    CurrentMoveAxis = FVector2D(ClampedX, ClampedZ);

    // Match FPSController.ts touch auto-sprint threshold (forward push >= 82%, low lateral drift)
    bAutoSprintActive = (ClampedZ <= -0.82f && FMath::Abs(ClampedX) < 0.65f);
    OnMoveAxisChanged.Broadcast(ClampedX, ClampedZ);
}

void UVanguardMobileTouchWidget::SubmitTouchLookDelta(float DeltaX, float DeltaY, float Sensitivity)
{
    const float SafeSens = FMath::Clamp(Sensitivity, 0.05f, 2.0f);
    OnLookDelta.Broadcast(DeltaX * SafeSens, DeltaY * SafeSens);
}

void UVanguardMobileTouchWidget::TriggerTouchAction(FName ActionName)
{
    if (!ActionName.IsNone())
    {
        OnTouchActionTriggered.Broadcast(ActionName);
    }
}
