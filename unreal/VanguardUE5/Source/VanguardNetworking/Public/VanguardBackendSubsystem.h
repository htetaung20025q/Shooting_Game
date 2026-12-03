#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "Interfaces/IHttpRequest.h"
#include "VanguardBackendTypes.h"
#include "VanguardBackendSubsystem.generated.h"

DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(
    FOnVanguardAuthComplete,
    bool, bSuccess,
    const FVanguardPlayerProfileDto&, Profile,
    const FString&, ErrorMessage
);

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(
    FOnVanguardProfileLoaded,
    bool, bSuccess,
    const FVanguardPlayerProfileDto&, Profile
);

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(
    FOnVanguardLeaderboardsLoaded,
    bool, bSuccess,
    const TArray<FVanguardLeaderboardEntryDto>&, Entries
);

DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(
    FOnVanguardMpStatsLoaded,
    bool, bSuccess,
    const FVanguardMpStatisticsDto&, Stats,
    const FString&, RawHistoryJson
);

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(
    FOnVanguardMissionResponse,
    bool, bSuccess,
    const FString&, RawPayloadJson
);

/**
 * Phase 7 Unreal C++ Integration Layer for Existing FastAPI + PostgreSQL Backend (`/api/v1/*`)
 * and Persistent Multiplayer Stats (`/api/mp/players/me/stats`).
 * Zero duplicated business logic; all mutations enforce strict Bearer JWT + Idempotency-Key hygiene.
 */
UCLASS()
class VANGUARDNETWORKING_API UVanguardBackendSubsystem : public UGameInstanceSubsystem
{
    GENERATED_BODY()

public:
    virtual void Initialize(FSubsystemCollectionBase& Collection) override;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Backend")
    FOnVanguardAuthComplete OnAuthComplete;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Backend")
    FOnVanguardProfileLoaded OnProfileLoaded;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Backend")
    FOnVanguardLeaderboardsLoaded OnLeaderboardsLoaded;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Backend")
    FOnVanguardMpStatsLoaded OnMpStatsLoaded;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Backend")
    FOnVanguardMissionResponse OnMissionResponse;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void RegisterOperator(const FString& Username, const FString& Email, const FString& Password, const FString& Callsign);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void LoginOperator(const FString& UsernameOrEmail, const FString& Password);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void LogoutClearSession();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void FetchMyProfile();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void UpdateCustomization(const FString& VisorColor, const FString& CamoId);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void UnlockWeaponIdempotent(FName WeaponId);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void FetchLeaderboards();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void FetchMissionProgress();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void SubmitMissionCompletion(const FVanguardMissionCompletionRequest& Request);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Backend")
    void FetchMpStatsAndMatchHistory();

    UFUNCTION(BlueprintPure, Category = "Vanguard|Backend")
    bool IsAuthenticated() const { return !CachedBearerJwt.IsEmpty(); }

    UFUNCTION(BlueprintPure, Category = "Vanguard|Backend")
    FString GetFastApiBaseUrl() const { return FastApiBaseUrl; }

private:
    FString FastApiBaseUrl = TEXT("http://127.0.0.1:8000/api/v1");
    FString ColyseusHttpBaseUrl = TEXT("http://127.0.0.1:2567/api/mp");
    FString CachedBearerJwt;

    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> CreateHttpRequest(
        const FString& FullUrl,
        const FString& Verb,
        bool bRequireAuth = true,
        bool bAttachIdempotencyKey = false
    ) const;

    static FString SerializeJson(const TSharedRef<FJsonObject>& Obj);
    static bool ParseProfileObject(const TSharedPtr<FJsonObject>& Obj, FVanguardPlayerProfileDto& OutDto);
    void HandleAuthHttpResponse(FHttpResponsePtr Response, bool bConnected);
    void HandleProfileHttpResponse(FHttpResponsePtr Response, bool bConnected);
};
