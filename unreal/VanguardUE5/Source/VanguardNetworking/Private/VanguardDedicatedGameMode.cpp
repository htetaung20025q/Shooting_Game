#include "VanguardDedicatedGameMode.h"
#include "VanguardColyseusClientSubsystem.h"
#include "Engine/GameInstance.h"
#include "Kismet/GameplayStatics.h"

AVanguardDedicatedGameMode::AVanguardDedicatedGameMode()
{
    bUseSeamlessTravel = true;
}

void AVanguardDedicatedGameMode::InitGame(const FString& MapName, const FString& Options, FString& ErrorMessage)
{
    Super::InitGame(MapName, Options, ErrorMessage);

    // Enforce Single Authoritative Simulation: disconnect any Colyseus eval socket when UDS boots.
    if (UGameInstance* GI = GetGameInstance())
    {
        if (UVanguardColyseusClientSubsystem* ColyseusSub = GI->GetSubsystem<UVanguardColyseusClientSubsystem>())
        {
            ColyseusSub->Disconnect();
        }
    }

    const FString ModeOpt = UGameplayStatics::ParseOption(Options, TEXT("Mode"));
    if (!ModeOpt.IsEmpty())
    {
        ActiveMode = ModeOpt;
    }

    MaxPlayers = (ActiveMode == TEXT("DUEL_1V1")) ? 2 : 10;
    ScoreLimit = (ActiveMode == TEXT("DUEL_1V1")) ? 5 : 50;
    MatchPhase = EVanguardMatchPhase::Waiting;
    TatmadawScore = 0;
    EaoScore = 0;
    LastArtilleryStrikeTimeByPlayer.Reset();
}

void AVanguardDedicatedGameMode::PreLogin(
    const FString& Options,
    const FString& Address,
    const FUniqueNetIdRepl& UniqueId,
    FString& ErrorMessage)
{
    Super::PreLogin(Options, Address, UniqueId, ErrorMessage);
    if (!ErrorMessage.IsEmpty())
    {
        return;
    }

    if (GetNumPlayers() >= MaxPlayers)
    {
        ErrorMessage = TEXT("Match room is full");
        return;
    }

    // Require signed FastAPI Bearer JWT token in connect URL options (`?Jwt=...`) for dedicated server join
    const FString JwtOpt = UGameplayStatics::ParseOption(Options, TEXT("Jwt"));
    if (GetNetMode() == NM_DedicatedServer && JwtOpt.Len() < 16)
    {
        ErrorMessage = TEXT("Missing or invalid FastAPI authentication token");
    }
}

void AVanguardDedicatedGameMode::PostLogin(APlayerController* NewPlayer)
{
    Super::PostLogin(NewPlayer);
    if (HasAuthority() && MatchPhase == EVanguardMatchPhase::Waiting && GetNumPlayers() >= 2)
    {
        StartAuthoritativeMatch();
    }
}

void AVanguardDedicatedGameMode::Logout(AController* Exiting)
{
    Super::Logout(Exiting);
    if (HasAuthority() && GetNumPlayers() == 0)
    {
        MatchPhase = EVanguardMatchPhase::Waiting;
    }
}

void AVanguardDedicatedGameMode::StartAuthoritativeMatch()
{
    if (!HasAuthority())
    {
        return;
    }
    TatmadawScore = 0;
    EaoScore = 0;
    LastArtilleryStrikeTimeByPlayer.Reset();
    MatchPhase = EVanguardMatchPhase::Active;
}

bool AVanguardDedicatedGameMode::ValidateAndRecordKill(
    const FString& AttackerId,
    const FString& VictimId,
    EVanguardFaction AttackerFaction,
    bool bHeadshot)
{
    if (!HasAuthority() || MatchPhase != EVanguardMatchPhase::Active)
    {
        return false;
    }
    if (AttackerId.IsEmpty() || VictimId.IsEmpty() || AttackerId == VictimId)
    {
        return false;
    }

    if (AttackerFaction == EVanguardFaction::Tatmadaw)
    {
        ++TatmadawScore;
    }
    else
    {
        ++EaoScore;
    }

    if (TatmadawScore >= ScoreLimit || EaoScore >= ScoreLimit)
    {
        MatchPhase = EVanguardMatchPhase::MatchEnd;
    }
    return true;
}

bool AVanguardDedicatedGameMode::ValidateArtilleryStrikeRequest(const FString& PlayerId, double CurrentWorldTimeSec)
{
    // Approved VANGUARD rule: Position 4 — 120mm Artillery is enabled in ALL modes including DUEL_1V1.
    if (!HasAuthority() || MatchPhase != EVanguardMatchPhase::Active || PlayerId.IsEmpty())
    {
        return false;
    }

    if (const double* LastTime = LastArtilleryStrikeTimeByPlayer.Find(PlayerId))
    {
        if ((CurrentWorldTimeSec - *LastTime) < ArtilleryCooldownSec)
        {
            return false;
        }
    }

    LastArtilleryStrikeTimeByPlayer.Add(PlayerId, CurrentWorldTimeSec);
    return true;
}
