#include "VanguardAIController.h"
#include "VanguardVehicleBase.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, VanguardAI);

void AVanguardAIController::IssueSquadCommand(
    EVanguardSquadCommand NewCommand,
    const FVector& LeaderLocationCm,
    const FVector& LeaderRightVector)
{
    if (BehaviorState == EVanguardAIBehaviorState::Defeated || BehaviorState == EVanguardAIBehaviorState::Seated)
    {
        return;
    }

    ActiveCommand = NewCommand;
    if (NewCommand == EVanguardSquadCommand::Hold)
    {
        StopMovement();
        return;
    }

    // Staggered tactical formation offset so squadmates never stack on top of the player
    const float LateralSign = (SquadMemberIndex % 2 == 0) ? 1.0f : -1.0f;
    const float Rank = static_cast<float>((SquadMemberIndex / 2) + 1);
    const FVector FormationGoal =
        LeaderLocationCm + LeaderRightVector.GetSafeNormal() * (LateralSign * 220.0f * Rank);

    BehaviorState = EVanguardAIBehaviorState::Patrol;
    MoveToLocation(FormationGoal, 160.0f);
}

bool AVanguardAIController::OrderBoardVehicle(AVanguardVehicleBase* TargetVehicle)
{
    if (!TargetVehicle || !GetPawn() || BehaviorState == EVanguardAIBehaviorState::Defeated)
    {
        return false;
    }

    const float DistCm = FVector::Dist(GetPawn()->GetActorLocation(), TargetVehicle->GetActorLocation());
    if (DistCm > 520.0f)
    {
        BehaviorState = EVanguardAIBehaviorState::Boarding;
        AssignedVehicle = TargetVehicle;
        MoveToActor(TargetVehicle, 260.0f);
        return true;
    }

    const int32 SeatIdx = TargetVehicle->TryBoardPawn(GetPawn(), false);
    if (SeatIdx != INDEX_NONE)
    {
        AssignedVehicle = TargetVehicle;
        BehaviorState = EVanguardAIBehaviorState::Seated;
        StopMovement();
        return true;
    }
    return false;
}

void AVanguardAIController::OrderDismountVehicle()
{
    if (AssignedVehicle.IsValid() && GetPawn())
    {
        FVector SafeExitCm;
        AssignedVehicle->DisembarkPawn(GetPawn(), SafeExitCm);
        AssignedVehicle = nullptr;
        BehaviorState = EVanguardAIBehaviorState::Patrol;
    }
}

void AVanguardAIController::EngageHostileActor(AActor* HostileTarget)
{
    if (!IsValid(HostileTarget) || BehaviorState == EVanguardAIBehaviorState::Defeated || BehaviorState == EVanguardAIBehaviorState::Seated)
    {
        return;
    }
    BehaviorState = EVanguardAIBehaviorState::Combat;
    SetFocus(HostileTarget);
}
