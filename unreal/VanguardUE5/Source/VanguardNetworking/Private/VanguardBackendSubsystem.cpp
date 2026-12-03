#include "VanguardBackendSubsystem.h"
#include "VanguardGameInstance.h"
#include "HttpModule.h"
#include "Interfaces/IHttpResponse.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Guid.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, VanguardNetworking);

void UVanguardBackendSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);
    if (GConfig)
    {
        GConfig->GetString(TEXT("VanguardBackend"), TEXT("FastApiBaseUrl"), FastApiBaseUrl, GEngineIni);
        GConfig->GetString(TEXT("VanguardBackend"), TEXT("ColyseusHttpBaseUrl"), ColyseusHttpBaseUrl, GEngineIni);
    }
}

TSharedRef<IHttpRequest, ESPMode::ThreadSafe> UVanguardBackendSubsystem::CreateHttpRequest(
    const FString& FullUrl,
    const FString& Verb,
    bool bRequireAuth,
    bool bAttachIdempotencyKey) const
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req = FHttpModule::Get().CreateRequest();
    Req->SetURL(FullUrl);
    Req->SetVerb(Verb);
    Req->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    if (bRequireAuth && !CachedBearerJwt.IsEmpty())
    {
        Req->SetHeader(TEXT("Authorization"), FString::Printf(TEXT("Bearer %s"), *CachedBearerJwt));
    }
    if (bAttachIdempotencyKey)
    {
        Req->SetHeader(TEXT("Idempotency-Key"), FGuid::NewGuid().ToString(EGuidFormats::DigitsWithHyphens));
    }
    return Req;
}

FString UVanguardBackendSubsystem::SerializeJson(const TSharedRef<FJsonObject>& Obj)
{
    FString Out;
    TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&Out);
    FJsonSerializer::Serialize(Obj, Writer);
    return Out;
}

bool UVanguardBackendSubsystem::ParseProfileObject(const TSharedPtr<FJsonObject>& Obj, FVanguardPlayerProfileDto& OutDto)
{
    if (!Obj.IsValid())
    {
        return false;
    }
    Obj->TryGetStringField(TEXT("user_id"), OutDto.UserId);
    Obj->TryGetStringField(TEXT("callsign"), OutDto.Callsign);
    Obj->TryGetNumberField(TEXT("level"), OutDto.Level);
    Obj->TryGetNumberField(TEXT("xp"), OutDto.Xp);
    Obj->TryGetNumberField(TEXT("credits"), OutDto.Credits);
    Obj->TryGetNumberField(TEXT("mmr"), OutDto.Mmr);
    Obj->TryGetStringField(TEXT("rank_tier"), OutDto.RankTier);
    Obj->TryGetNumberField(TEXT("kills"), OutDto.Kills);
    Obj->TryGetNumberField(TEXT("deaths"), OutDto.Deaths);
    Obj->TryGetNumberField(TEXT("headshots"), OutDto.Headshots);
    Obj->TryGetNumberField(TEXT("wins"), OutDto.Wins);
    Obj->TryGetNumberField(TEXT("matches_played"), OutDto.MatchesPlayed);

    OutDto.UnlockedWeapons.Reset();
    const TArray<TSharedPtr<FJsonValue>>* WeaponsArr = nullptr;
    if (Obj->TryGetArrayField(TEXT("unlocked_weapons"), WeaponsArr) && WeaponsArr)
    {
        for (const TSharedPtr<FJsonValue>& Val : *WeaponsArr)
        {
            if (Val.IsValid())
            {
                OutDto.UnlockedWeapons.Add(FName(*Val->AsString()));
            }
        }
    }

    const TSharedPtr<FJsonObject>* CustObj = nullptr;
    if (Obj->TryGetObjectField(TEXT("customization"), CustObj) && CustObj && CustObj->IsValid())
    {
        (*CustObj)->TryGetStringField(TEXT("visorColor"), OutDto.VisorColor);
        (*CustObj)->TryGetStringField(TEXT("camoId"), OutDto.CamoId);
    }
    return !OutDto.UserId.IsEmpty();
}

void UVanguardBackendSubsystem::HandleAuthHttpResponse(FHttpResponsePtr Response, bool bConnected)
{
    FVanguardPlayerProfileDto Profile;
    if (!bConnected || !Response.IsValid() || Response->GetResponseCode() >= 400)
    {
        const FString Err = Response.IsValid()
            ? FString::Printf(TEXT("Authentication failed (HTTP %d)"), Response->GetResponseCode())
            : TEXT("Backend server unreachable");
        OnAuthComplete.Broadcast(false, Profile, Err);
        return;
    }

    TSharedPtr<FJsonObject> Root;
    TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Response->GetContentAsString());
    if (!FJsonSerializer::Deserialize(Reader, Root) || !Root.IsValid())
    {
        OnAuthComplete.Broadcast(false, Profile, TEXT("Malformed auth response"));
        return;
    }

    CachedBearerJwt = Root->GetStringField(TEXT("access_token"));
    const TSharedPtr<FJsonObject>* ProfileObj = nullptr;
    if (Root->TryGetObjectField(TEXT("profile"), ProfileObj) && ProfileObj)
    {
        ParseProfileObject(*ProfileObj, Profile);
    }

    if (UVanguardGameInstance* GI = Cast<UVanguardGameInstance>(GetGameInstance()))
    {
        GI->AccessTokenJwt = CachedBearerJwt;
        GI->PlayerUserId = Profile.UserId;
        GI->PlayerCallsign = Profile.Callsign;
    }

    OnAuthComplete.Broadcast(!CachedBearerJwt.IsEmpty(), Profile, TEXT(""));
}

void UVanguardBackendSubsystem::HandleProfileHttpResponse(FHttpResponsePtr Response, bool bConnected)
{
    FVanguardPlayerProfileDto Profile;
    if (!bConnected || !Response.IsValid() || Response->GetResponseCode() != 200)
    {
        OnProfileLoaded.Broadcast(false, Profile);
        return;
    }

    TSharedPtr<FJsonObject> Root;
    TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Response->GetContentAsString());
    const bool bOk = FJsonSerializer::Deserialize(Reader, Root) && ParseProfileObject(Root, Profile);
    OnProfileLoaded.Broadcast(bOk, Profile);
}

void UVanguardBackendSubsystem::RegisterOperator(
    const FString& Username,
    const FString& Email,
    const FString& Password,
    const FString& Callsign)
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req = CreateHttpRequest(FastApiBaseUrl + TEXT("/auth/register"), TEXT("POST"), false);
    TSharedRef<FJsonObject> Body = MakeShared<FJsonObject>();
    Body->SetStringField(TEXT("username"), Username);
    Body->SetStringField(TEXT("email"), Email);
    Body->SetStringField(TEXT("password"), Password);
    Body->SetStringField(TEXT("callsign"), Callsign);
    Req->SetContentAsString(SerializeJson(Body));

    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        HandleAuthHttpResponse(Resp, bOk);
    });
    Req->ProcessRequest();
}

void UVanguardBackendSubsystem::LoginOperator(const FString& UsernameOrEmail, const FString& Password)
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req = CreateHttpRequest(FastApiBaseUrl + TEXT("/auth/login"), TEXT("POST"), false);
    TSharedRef<FJsonObject> Body = MakeShared<FJsonObject>();
    Body->SetStringField(TEXT("username_or_email"), UsernameOrEmail);
    Body->SetStringField(TEXT("password"), Password);
    Req->SetContentAsString(SerializeJson(Body));

    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        HandleAuthHttpResponse(Resp, bOk);
    });
    Req->ProcessRequest();
}

void UVanguardBackendSubsystem::LogoutClearSession()
{
    CachedBearerJwt.Empty();
    if (UVanguardGameInstance* GI = Cast<UVanguardGameInstance>(GetGameInstance()))
    {
        GI->AccessTokenJwt.Empty();
        GI->PlayerUserId.Empty();
    }
}

void UVanguardBackendSubsystem::FetchMyProfile()
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req = CreateHttpRequest(FastApiBaseUrl + TEXT("/profiles/me"), TEXT("GET"), true);
    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        HandleProfileHttpResponse(Resp, bOk);
    });
    Req->ProcessRequest();
}

void UVanguardBackendSubsystem::UpdateCustomization(const FString& VisorColor, const FString& CamoId)
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req = CreateHttpRequest(FastApiBaseUrl + TEXT("/profiles/me/customization"), TEXT("PATCH"), true);
    TSharedRef<FJsonObject> Body = MakeShared<FJsonObject>();
    Body->SetStringField(TEXT("visor_color"), VisorColor);
    Body->SetStringField(TEXT("camo_id"), CamoId);
    Req->SetContentAsString(SerializeJson(Body));

    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        HandleProfileHttpResponse(Resp, bOk);
    });
    Req->ProcessRequest();
}

void UVanguardBackendSubsystem::UnlockWeaponIdempotent(FName WeaponId)
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req =
        CreateHttpRequest(FastApiBaseUrl + TEXT("/progression/unlock-weapon"), TEXT("POST"), true, true);
    TSharedRef<FJsonObject> Body = MakeShared<FJsonObject>();
    Body->SetStringField(TEXT("weapon_id"), WeaponId.ToString());
    Req->SetContentAsString(SerializeJson(Body));

    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        HandleProfileHttpResponse(Resp, bOk);
    });
    Req->ProcessRequest();
}

void UVanguardBackendSubsystem::FetchLeaderboards()
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req = CreateHttpRequest(FastApiBaseUrl + TEXT("/leaderboards"), TEXT("GET"), false);
    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        TArray<FVanguardLeaderboardEntryDto> Entries;
        if (!bOk || !Resp.IsValid() || Resp->GetResponseCode() != 200)
        {
            OnLeaderboardsLoaded.Broadcast(false, Entries);
            return;
        }
        TArray<TSharedPtr<FJsonValue>> Arr;
        TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Resp->GetContentAsString());
        if (FJsonSerializer::Deserialize(Reader, Arr))
        {
            for (const TSharedPtr<FJsonValue>& Val : Arr)
            {
                const TSharedPtr<FJsonObject> Obj = Val.IsValid() ? Val->AsObject() : nullptr;
                if (!Obj.IsValid()) continue;
                FVanguardLeaderboardEntryDto Row;
                Obj->TryGetNumberField(TEXT("rank"), Row.Rank);
                Obj->TryGetStringField(TEXT("callsign"), Row.Callsign);
                Obj->TryGetNumberField(TEXT("level"), Row.Level);
                Obj->TryGetNumberField(TEXT("mmr"), Row.Mmr);
                Obj->TryGetStringField(TEXT("rank_tier"), Row.RankTier);
                Obj->TryGetNumberField(TEXT("kills"), Row.Kills);
                Obj->TryGetNumberField(TEXT("deaths"), Row.Deaths);
                Obj->TryGetNumberField(TEXT("wins"), Row.Wins);
                Entries.Add(Row);
            }
            OnLeaderboardsLoaded.Broadcast(true, Entries);
            return;
        }
        OnLeaderboardsLoaded.Broadcast(false, Entries);
    });
    Req->ProcessRequest();
}

void UVanguardBackendSubsystem::FetchMissionProgress()
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req = CreateHttpRequest(FastApiBaseUrl + TEXT("/missions/progress"), TEXT("GET"), true);
    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        const bool bSuccess = bOk && Resp.IsValid() && Resp->GetResponseCode() == 200;
        OnMissionResponse.Broadcast(bSuccess, bSuccess ? Resp->GetContentAsString() : TEXT(""));
    });
    Req->ProcessRequest();
}

void UVanguardBackendSubsystem::SubmitMissionCompletion(const FVanguardMissionCompletionRequest& Request)
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req =
        CreateHttpRequest(FastApiBaseUrl + TEXT("/missions/complete"), TEXT("POST"), true, true);
    TSharedRef<FJsonObject> Body = MakeShared<FJsonObject>();
    Body->SetStringField(TEXT("mission_id"), Request.MissionId);
    Body->SetStringField(TEXT("difficulty"), Request.Difficulty);
    Body->SetNumberField(TEXT("duration_sec"), FMath::Clamp(Request.DurationSec, 1.0f, 7200.0f));
    Body->SetNumberField(TEXT("kills"), FMath::Clamp(Request.Kills, 0, 500));
    Body->SetNumberField(TEXT("headshots"), FMath::Clamp(Request.Headshots, 0, 500));
    Body->SetBoolField(TEXT("optional_completed"), Request.bOptionalCompleted);
    Body->SetNumberField(TEXT("squad_survived_ratio"), FMath::Clamp(Request.SquadSurvivedRatio, 0.0f, 1.0f));
    Req->SetContentAsString(SerializeJson(Body));

    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        const bool bSuccess = bOk && Resp.IsValid() && Resp->GetResponseCode() == 200;
        OnMissionResponse.Broadcast(bSuccess, bSuccess ? Resp->GetContentAsString() : TEXT(""));
    });
    Req->ProcessRequest();
}

void UVanguardBackendSubsystem::FetchMpStatsAndMatchHistory()
{
    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req =
        CreateHttpRequest(ColyseusHttpBaseUrl + TEXT("/players/me/stats"), TEXT("GET"), true);
    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        FVanguardMpStatisticsDto Stats;
        if (!bOk || !Resp.IsValid() || Resp->GetResponseCode() != 200)
        {
            OnMpStatsLoaded.Broadcast(false, Stats, TEXT(""));
            return;
        }
        const FString RawBody = Resp->GetContentAsString();
        TSharedPtr<FJsonObject> Root;
        TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(RawBody);
        if (FJsonSerializer::Deserialize(Reader, Root) && Root.IsValid())
        {
            const TSharedPtr<FJsonObject>* StatsObj = nullptr;
            if (Root->TryGetObjectField(TEXT("statistics"), StatsObj) && StatsObj && StatsObj->IsValid())
            {
                (*StatsObj)->TryGetNumberField(TEXT("duelWins"), Stats.DuelWins);
                (*StatsObj)->TryGetNumberField(TEXT("duelLosses"), Stats.DuelLosses);
                (*StatsObj)->TryGetNumberField(TEXT("teamWins"), Stats.TeamWins);
                (*StatsObj)->TryGetNumberField(TEXT("teamLosses"), Stats.TeamLosses);
                (*StatsObj)->TryGetNumberField(TEXT("totalKills"), Stats.TotalKills);
                (*StatsObj)->TryGetNumberField(TEXT("totalDeaths"), Stats.TotalDeaths);
                (*StatsObj)->TryGetNumberField(TEXT("totalMatches"), Stats.TotalMatches);
                (*StatsObj)->TryGetNumberField(TEXT("zombieKills"), Stats.ZombieKills);
                (*StatsObj)->TryGetNumberField(TEXT("citiesLiberated"), Stats.CitiesLiberated);
            }
            OnMpStatsLoaded.Broadcast(true, Stats, RawBody);
            return;
        }
        OnMpStatsLoaded.Broadcast(false, Stats, TEXT(""));
    });
    Req->ProcessRequest();
}
