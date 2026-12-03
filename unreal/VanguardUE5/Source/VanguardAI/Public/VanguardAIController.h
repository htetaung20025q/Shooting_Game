#pragma once

#include "CoreMinimal.h"
#include "AIController.h"
#include "VanguardTypes.h"
#include "VanguardAIController.generated.h"

class AVanguardVehicleBase;

UENUM(BlueprintType)
enum class EVanguardAIBehaviorState : uint8
{
    Patrol   UMETA(DisplayName = "Patrol / Follow"),
    Alert    UMETA(DisplayName = "Alert"),
    Combat   UMETA(DisplayName = "Combat Engagement"),
    Boarding UMETA(DisplayName = "Boarding Vehicle"),
    Seated   UMETA(DisplayName = "Seated Passenger"),
    Defeated UMETA(DisplayName = "Defeated")
};

/**
 * Phase 5 Tactical Squad AI Controller:
 * - State machine (Patrol / Alert / Combat / Boarding / Seated / Defeated)
 * - Formation Follow / Hold / Regroup squad commands
 * - Automatic 6x6 Truck / 4x4 Car / Helicopter boarding & safe dismounting
 */
UCLASS()
class VANGUARDAI_API AVanguardAIController : public AAIController
{
    GENERATED_BODY()

public:
    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|AI")
    EVanguardSquadCommand ActiveCommand = EVanguardSquadCommand::Follow;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|AI")
    EVanguardAIBehaviorState BehaviorState = EVanguardAIBehaviorState::Patrol;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|AI")
    TWeakObjectPtr<AVanguardVehicleBase> AssignedVehicle;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Vanguard|AI")
    int32 SquadMemberIndex = 0;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|AI")
    void IssueSquadCommand(EVanguardSquadCommand NewCommand, const FVector& LeaderLocationCm, const FVector& LeaderRightVector);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|AI")
    bool OrderBoardVehicle(AVanguardVehicleBase* TargetVehicle);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|AI")
    void OrderDismountVehicle();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|AI")
    void EngageHostileActor(AActor* HostileTarget);
};
