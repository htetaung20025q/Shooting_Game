#pragma once

#include "CoreMinimal.h"
#include "VanguardGameInstance.h"
#include "VanguardMultiplayerTypes.h"
#include "VanguardDedicatedGameMode.generated.h"

UENUM(BlueprintType)
enum class EVanguardMatchPhase : uint8
{
    Waiting   UMETA(DisplayName = "Waiting"),
    PreRound  UMETA(DisplayName = "Pre-Round"),
    Active    UMETA(DisplayName = "Active"),
    RoundEnd  UMETA(DisplayName = "Round End"),
    MatchEnd  UMETA(DisplayName = "Match End")
};

/**
 * Controlled Migration Target (Phase 8): Authoritative Unreal Dedicated Server GameMode.
 *
 * When deployed on `VanguardUE5Server` (Linux UDP 60Hz), this GameMode becomes the
 * SOLE authoritative match simulation:
 *  - Authoritative movement/physics (UE5 CharacterMovementComponent + Chaos Vehicle ground contact)
 *  - Authoritative hit validation, recoil cadence, Stinger IR lock-on, and 120mm artillery (incl. 1v1)
 *  - Explicitly shuts down any Colyseus eval socket so dual authoritative servers never coexist
 *  - Reuses existing FastAPI + PostgreSQL for authentication, profiles, and persistent statistics
 */
UCLASS()
class VANGUARDNETWORKING_API AVanguardDedicatedGameMode : public AVanguardGameModeBase
{
    GENERATED_BODY()

public:
    AVanguardDedicatedGameMode();

    virtual void InitGame(const FString& MapName, const FString& Options, FString& ErrorMessage) override;
    virtual void PreLogin(const FString& Options, const FString& Address, const FUniqueNetIdRepl& UniqueId, FString& ErrorMessage) override;
    virtual void PostLogin(APlayerController* NewPlayer) override;
    virtual void Logout(AController* Exiting) override;

    UFUNCTION(BlueprintCallable, BlueprintAuthorityOnly, Category = "Vanguard|DedicatedServer")
    void StartAuthoritativeMatch();

    UFUNCTION(BlueprintCallable, BlueprintAuthorityOnly, Category = "Vanguard|DedicatedServer")
    bool ValidateAndRecordKill(const FString& AttackerId, const FString& VictimId, EVanguardFaction AttackerFaction, bool bHeadshot);

    UFUNCTION(BlueprintCallable, BlueprintAuthorityOnly, Category = "Vanguard|DedicatedServer")
    bool ValidateArtilleryStrikeRequest(const FString& PlayerId, double CurrentWorldTimeSec);

    UFUNCTION(BlueprintPure, Category = "Vanguard|DedicatedServer")
    EVanguardMatchPhase GetMatchPhase() const { return MatchPhase; }

    UFUNCTION(BlueprintPure, Category = "Vanguard|DedicatedServer")
    int32 GetScoreLimit() const { return ScoreLimit; }

    UFUNCTION(BlueprintPure, Category = "Vanguard|DedicatedServer")
    int32 GetTatmadawScore() const { return TatmadawScore; }

    UFUNCTION(BlueprintPure, Category = "Vanguard|DedicatedServer")
    int32 GetEaoScore() const { return EaoScore; }

private:
    static constexpr double ArtilleryCooldownSec = 26.0;

    UPROPERTY(EditDefaultsOnly, Category = "Vanguard|Match")
    FString ActiveMode = TEXT("DUEL_1V1");

    UPROPERTY(EditDefaultsOnly, Category = "Vanguard|Match")
    int32 MaxPlayers = 10;

    UPROPERTY(EditDefaultsOnly, Category = "Vanguard|Match")
    int32 ScoreLimit = 10;

    UPROPERTY(VisibleInstanceOnly, Category = "Vanguard|Match")
    EVanguardMatchPhase MatchPhase = EVanguardMatchPhase::Waiting;

    UPROPERTY(VisibleInstanceOnly, Category = "Vanguard|Match")
    int32 TatmadawScore = 0;

    UPROPERTY(VisibleInstanceOnly, Category = "Vanguard|Match")
    int32 EaoScore = 0;

    /** Server-authoritative per-player artillery cooldown timestamps (seconds). */
    TMap<FString, double> LastArtilleryStrikeTimeByPlayer;
};
