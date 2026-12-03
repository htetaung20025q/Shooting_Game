#pragma once

#include "CoreMinimal.h"
#include "VanguardBackendTypes.generated.h"

USTRUCT(BlueprintType)
struct VANGUARDNETWORKING_API FVanguardPlayerProfileDto
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    FString UserId;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    FString Callsign;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    int32 Level = 1;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    int32 Xp = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    int32 Credits = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    int32 Mmr = 1000;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    FString RankTier;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    int32 Kills = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    int32 Deaths = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    int32 Headshots = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    int32 Wins = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    int32 MatchesPlayed = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    TArray<FName> UnlockedWeapons;

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    FString VisorColor = TEXT("cyan");

    UPROPERTY(BlueprintReadOnly, Category = "Profile")
    FString CamoId = TEXT("urban_slate");
};

USTRUCT(BlueprintType)
struct VANGUARDNETWORKING_API FVanguardLeaderboardEntryDto
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly, Category = "Leaderboard")
    int32 Rank = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Leaderboard")
    FString Callsign;

    UPROPERTY(BlueprintReadOnly, Category = "Leaderboard")
    int32 Level = 1;

    UPROPERTY(BlueprintReadOnly, Category = "Leaderboard")
    int32 Mmr = 1000;

    UPROPERTY(BlueprintReadOnly, Category = "Leaderboard")
    FString RankTier;

    UPROPERTY(BlueprintReadOnly, Category = "Leaderboard")
    int32 Kills = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Leaderboard")
    int32 Deaths = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Leaderboard")
    int32 Wins = 0;
};

USTRUCT(BlueprintType)
struct VANGUARDNETWORKING_API FVanguardMissionCompletionRequest
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Mission")
    FString MissionId = TEXT("op_01_river_outpost");

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Mission")
    FString Difficulty = TEXT("RECRUIT");

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Mission")
    float DurationSec = 120.0f;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Mission")
    int32 Kills = 0;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Mission")
    int32 Headshots = 0;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Mission")
    bool bOptionalCompleted = false;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Mission")
    float SquadSurvivedRatio = 1.0f;
};

USTRUCT(BlueprintType)
struct VANGUARDNETWORKING_API FVanguardMpStatisticsDto
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly, Category = "Stats")
    int32 DuelWins = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Stats")
    int32 DuelLosses = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Stats")
    int32 TeamWins = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Stats")
    int32 TeamLosses = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Stats")
    int32 TotalKills = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Stats")
    int32 TotalDeaths = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Stats")
    int32 TotalMatches = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Stats")
    int32 ZombieKills = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Stats")
    int32 CitiesLiberated = 0;
};
