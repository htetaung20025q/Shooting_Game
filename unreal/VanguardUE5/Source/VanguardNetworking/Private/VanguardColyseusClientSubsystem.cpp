#include "VanguardColyseusClientSubsystem.h"
#include "VanguardGameInstance.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "WebSocketsModule.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "Engine/World.h"

void UVanguardColyseusClientSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
    Super::Initialize(Collection);
    if (GConfig)
    {
        GConfig->GetString(TEXT("VanguardBackend"), TEXT("ColyseusHttpBaseUrl"), ColyseusHttpBaseUrl, GEngineIni);
        GConfig->GetString(TEXT("VanguardBackend"), TEXT("ColyseusWsBaseUrl"), ColyseusWsBaseUrl, GEngineIni);
    }
}

void UVanguardColyseusClientSubsystem::Deinitialize()
{
    Disconnect();
    Super::Deinitialize();
}

bool UVanguardColyseusClientSubsystem::CanActivateColyseusBridge() const
{
    if (const UWorld* World = GetWorld())
    {
        const ENetMode NetMode = World->GetNetMode();
        if (NetMode == NM_DedicatedServer || NetMode == NM_ListenServer || NetMode == NM_Client)
        {
            return false;
        }
    }
    return true;
}

void UVanguardColyseusClientSubsystem::CreatePrivateRoomAndConnect(
    const FString& Mode,
    const FString& MapId,
    const FString& PreferredTeam)
{
    if (!CanActivateColyseusBridge())
    {
        OnRoomReserved.Broadcast(false, FVanguardSeatReservationDto(), TEXT("Blocked: Unreal Dedicated Server replication is already authoritative."));
        return;
    }

    const UVanguardGameInstance* GI = Cast<UVanguardGameInstance>(GetGameInstance());
    if (!GI || GI->AccessTokenJwt.IsEmpty())
    {
        OnRoomReserved.Broadcast(false, FVanguardSeatReservationDto(), TEXT("Missing Bearer JWT. Authenticate with FastAPI first."));
        return;
    }

    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req = FHttpModule::Get().CreateRequest();
    Req->SetURL(ColyseusHttpBaseUrl + TEXT("/rooms/create"));
    Req->SetVerb(TEXT("POST"));
    Req->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    Req->SetHeader(TEXT("Authorization"), FString::Printf(TEXT("Bearer %s"), *GI->AccessTokenJwt));

    TSharedRef<FJsonObject> Body = MakeShared<FJsonObject>();
    Body->SetStringField(TEXT("mode"), Mode);
    Body->SetStringField(TEXT("mapId"), MapId);
    Body->SetStringField(TEXT("preferredTeam"), PreferredTeam);

    FString OutJson;
    TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutJson);
    FJsonSerializer::Serialize(Body, Writer);
    Req->SetContentAsString(OutJson);

    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        HandleReservationHttpResponse(Resp, bOk);
    });
    Req->ProcessRequest();
}

void UVanguardColyseusClientSubsystem::JoinRoomByCodeAndConnect(const FString& RoomCode, const FString& PreferredTeam)
{
    if (!CanActivateColyseusBridge())
    {
        OnRoomReserved.Broadcast(false, FVanguardSeatReservationDto(), TEXT("Blocked: Unreal Dedicated Server replication is already authoritative."));
        return;
    }

    const UVanguardGameInstance* GI = Cast<UVanguardGameInstance>(GetGameInstance());
    if (!GI || GI->AccessTokenJwt.IsEmpty())
    {
        OnRoomReserved.Broadcast(false, FVanguardSeatReservationDto(), TEXT("Missing Bearer JWT. Authenticate with FastAPI first."));
        return;
    }

    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Req = FHttpModule::Get().CreateRequest();
    Req->SetURL(ColyseusHttpBaseUrl + TEXT("/rooms/join-by-code"));
    Req->SetVerb(TEXT("POST"));
    Req->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
    Req->SetHeader(TEXT("Authorization"), FString::Printf(TEXT("Bearer %s"), *GI->AccessTokenJwt));

    TSharedRef<FJsonObject> Body = MakeShared<FJsonObject>();
    Body->SetStringField(TEXT("roomCode"), RoomCode);
    Body->SetStringField(TEXT("preferredTeam"), PreferredTeam);

    FString OutJson;
    TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutJson);
    FJsonSerializer::Serialize(Body, Writer);
    Req->SetContentAsString(OutJson);

    Req->OnProcessRequestComplete().BindWeakLambda(this, [this](FHttpRequestPtr, FHttpResponsePtr Resp, bool bOk) {
        HandleReservationHttpResponse(Resp, bOk);
    });
    Req->ProcessRequest();
}

void UVanguardColyseusClientSubsystem::HandleReservationHttpResponse(FHttpResponsePtr Response, bool bConnected)
{
    FVanguardSeatReservationDto Reservation;
    if (!bConnected || !Response.IsValid() || Response->GetResponseCode() >= 400)
    {
        const FString Err = Response.IsValid()
            ? FString::Printf(TEXT("Seat reservation rejected (HTTP %d)"), Response->GetResponseCode())
            : TEXT("Colyseus HTTP server unreachable");
        OnRoomReserved.Broadcast(false, Reservation, Err);
        return;
    }

    TSharedPtr<FJsonObject> Root;
    TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Response->GetContentAsString());
    if (!FJsonSerializer::Deserialize(Reader, Root) || !Root.IsValid())
    {
        OnRoomReserved.Broadcast(false, Reservation, TEXT("Malformed reservation JSON"));
        return;
    }

    Root->TryGetStringField(TEXT("dbRoomId"), Reservation.DbRoomId);
    Root->TryGetStringField(TEXT("colyseusRoomId"), Reservation.ColyseusRoomId);
    Root->TryGetStringField(TEXT("roomCode"), Reservation.RoomCode);
    Root->TryGetStringField(TEXT("mode"), Reservation.Mode);
    Root->TryGetNumberField(TEXT("maxPlayers"), Reservation.MaxPlayers);
    Root->TryGetStringField(TEXT("roomEntryToken"), Reservation.RoomEntryToken);

    const TSharedPtr<FJsonObject>* ResObj = nullptr;
    if (Root->TryGetObjectField(TEXT("reservation"), ResObj) && ResObj && ResObj->IsValid())
    {
        (*ResObj)->TryGetStringField(TEXT("sessionId"), Reservation.SessionId);
        const TSharedPtr<FJsonObject>* RoomObj = nullptr;
        if ((*ResObj)->TryGetObjectField(TEXT("room"), RoomObj) && RoomObj && RoomObj->IsValid())
        {
            (*RoomObj)->TryGetStringField(TEXT("processId"), Reservation.ProcessId);
            if (Reservation.ColyseusRoomId.IsEmpty())
            {
                (*RoomObj)->TryGetStringField(TEXT("roomId"), Reservation.ColyseusRoomId);
            }
        }
    }

    const bool bValid = !Reservation.SessionId.IsEmpty() && !Reservation.ColyseusRoomId.IsEmpty();
    OnRoomReserved.Broadcast(bValid, Reservation, bValid ? TEXT("") : TEXT("Incomplete Colyseus seat reservation"));
    if (bValid)
    {
        ConnectWithReservation(Reservation);
    }
}

bool UVanguardColyseusClientSubsystem::ConnectWithReservation(const FVanguardSeatReservationDto& Reservation)
{
    if (!CanActivateColyseusBridge())
    {
        OnSocketStateChanged.Broadcast(false, TEXT("Blocked by Single Authoritative Simulation Guard"));
        return false;
    }

    Disconnect();
    ActiveReservation = Reservation;

    if (!FModuleManager::Get().IsModuleLoaded(TEXT("WebSockets")))
    {
        FModuleManager::Get().LoadModule(TEXT("WebSockets"));
    }

    const FString WsUrl = FString::Printf(
        TEXT("%s/%s/%s?sessionId=%s"),
        *ColyseusWsBaseUrl,
        *Reservation.ProcessId,
        *Reservation.ColyseusRoomId,
        *Reservation.SessionId
    );

    ActiveSocket = FWebSocketsModule::Get().CreateWebSocket(WsUrl, TEXT(""));
    SessionStartSeconds = FPlatformTime::Seconds();
    ActiveAuthorityMode = EVanguardAuthorityMode::ColyseusEvalBridge;

    ActiveSocket->OnConnected().AddWeakLambda(this, [this]() {
        OnSocketStateChanged.Broadcast(true, TEXT("WebSocket transport open; awaiting Colyseus JOIN_ROOM frame"));
    });

    ActiveSocket->OnConnectionError().AddWeakLambda(this, [this](const FString& Error) {
        ActiveAuthorityMode = EVanguardAuthorityMode::OfflineSolo;
        OnSocketStateChanged.Broadcast(false, FString::Printf(TEXT("WebSocket error: %s"), *Error));
    });

    ActiveSocket->OnClosed().AddWeakLambda(this, [this](int32 StatusCode, const FString& Reason, bool) {
        bJoinAcked = false;
        ActiveAuthorityMode = EVanguardAuthorityMode::OfflineSolo;
        OnSocketStateChanged.Broadcast(false, FString::Printf(TEXT("Closed (%d): %s"), StatusCode, *Reason));
    });

    ActiveSocket->OnRawMessage().AddWeakLambda(this, [this](const void* Data, SIZE_T Size, SIZE_T BytesRemaining) {
        HandleRawWsFrame(Data, Size, BytesRemaining);
    });

    ActiveSocket->Connect();
    return true;
}

void UVanguardColyseusClientSubsystem::Disconnect()
{
    if (ActiveSocket.IsValid())
    {
        if (ActiveSocket->IsConnected())
        {
            ActiveSocket->Close(1000, TEXT("ClientDisconnect"));
        }
        ActiveSocket.Reset();
    }
    bJoinAcked = false;
    if (ActiveAuthorityMode == EVanguardAuthorityMode::ColyseusEvalBridge)
    {
        ActiveAuthorityMode = EVanguardAuthorityMode::OfflineSolo;
    }
}

void UVanguardColyseusClientSubsystem::HandleRawWsFrame(const void* Data, SIZE_T Size, SIZE_T BytesRemaining)
{
    if (!Data || Size == 0)
    {
        return;
    }

    TotalBytesReceived += static_cast<uint64>(Size);
    ++PacketsReceived;

    const uint8* Bytes = static_cast<const uint8*>(Data);
    const uint8 ProtoCode = Bytes[0];

    switch (ProtoCode)
    {
    case ColyseusProtoJoinRoom:
    {
        // Colyseus 0.16 requires client to ACK JOIN_ROOM by echoing single byte 0x0A.
        if (ActiveSocket.IsValid() && ActiveSocket->IsConnected())
        {
            const uint8 AckByte = ColyseusProtoJoinRoom;
            ActiveSocket->Send(&AckByte, 1, true);
            TotalBytesSent += 1;
            ++PacketsSent;
            bJoinAcked = true;
            OnSocketStateChanged.Broadcast(true, TEXT("Colyseus JOIN_ROOM ACK sent (session active)"));
        }
        break;
    }
    case ColyseusProtoRoomState:
    case ColyseusProtoRoomStatePatch:
    {
        // Track @colyseus/schema v3 binary state/patch frames for bandwidth & decode-complexity audit.
        ++SchemaPatchFramesReceived;
        break;
    }
    case ColyseusProtoRoomData:
    {
        // If a net:pong reply arrives after SendPingProbe(), update RTT & RFC 3550 jitter.
        if (LastPingSentSeconds > 0.0)
        {
            const float SampleRttMs = static_cast<float>((FPlatformTime::Seconds() - LastPingSentSeconds) * 1000.0);
            if (SampleRttMs >= 0.0f && SampleRttMs <= 2000.0f)
            {
                const float DeltaMs = FMath::Abs(SampleRttMs - LastRttMs);
                RunningJitterMs += (DeltaMs - RunningJitterMs) / 16.0f;
                LastRttMs = SampleRttMs;
                RttSamplesMs.Add(SampleRttMs);
                LastPingSentSeconds = 0.0;
                OnTelemetryUpdated.Broadcast(GetTelemetrySnapshot());
            }
        }
        break;
    }
    case ColyseusProtoError:
    {
        ++ProtocolDecodeErrors;
        OnSocketStateChanged.Broadcast(false, TEXT("Colyseus protocol error frame received (code 11)"));
        break;
    }
    case ColyseusProtoLeaveRoom:
    {
        Disconnect();
        break;
    }
    default:
        ++ProtocolDecodeErrors;
        break;
    }
}

void UVanguardColyseusClientSubsystem::AppendMsgPackString(TArray<uint8>& OutBuf, const FString& Str)
{
    FTCHARToUTF8 Utf8(*Str);
    const int32 Len = Utf8.Length();
    if (Len <= 31)
    {
        OutBuf.Add(static_cast<uint8>(0xA0 | Len));
    }
    else if (Len <= 255)
    {
        OutBuf.Add(0xD9);
        OutBuf.Add(static_cast<uint8>(Len));
    }
    else
    {
        OutBuf.Add(0xDA);
        OutBuf.Add(static_cast<uint8>((Len >> 8) & 0xFF));
        OutBuf.Add(static_cast<uint8>(Len & 0xFF));
    }
    OutBuf.Append(reinterpret_cast<const uint8*>(Utf8.Get()), Len);
}

void UVanguardColyseusClientSubsystem::SendColyseusRoomDataJson(
    const FString& MessageType,
    const TSharedRef<FJsonObject>& Payload)
{
    if (!ActiveSocket.IsValid() || !ActiveSocket->IsConnected() || !bJoinAcked)
    {
        return;
    }

    FString JsonStr;
    TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&JsonStr);
    FJsonSerializer::Serialize(Payload, Writer);

    // Frame: [Protocol.ROOM_DATA (13)][MsgPack string: MessageType][MsgPack string: JSON payload for bridge eval]
    TArray<uint8> Frame;
    Frame.Reserve(MessageType.Len() + JsonStr.Len() + 16);
    Frame.Add(ColyseusProtoRoomData);
    AppendMsgPackString(Frame, MessageType);
    AppendMsgPackString(Frame, JsonStr);

    ActiveSocket->Send(Frame.GetData(), Frame.Num(), true);
    TotalBytesSent += static_cast<uint64>(Frame.Num());
    ++PacketsSent;
}

void UVanguardColyseusClientSubsystem::SendPingProbe()
{
    LastPingSentSeconds = FPlatformTime::Seconds();
    TSharedRef<FJsonObject> Payload = MakeShared<FJsonObject>();
    Payload->SetNumberField(TEXT("clientTs"), FMath::RoundToDouble(LastPingSentSeconds * 1000.0));
    SendColyseusRoomDataJson(TEXT("net:ping"), Payload);
}

void UVanguardColyseusClientSubsystem::SendCombatInput(const FVanguardColyseusInputCmd& Cmd)
{
    TSharedRef<FJsonObject> Payload = MakeShared<FJsonObject>();
    Payload->SetNumberField(TEXT("seq"), FMath::Max(1, Cmd.Seq));
    Payload->SetNumberField(TEXT("dt"), FMath::Clamp(Cmd.DeltaTime, 0.004f, 0.08f));
    Payload->SetBoolField(TEXT("forward"), Cmd.bForward);
    Payload->SetBoolField(TEXT("backward"), Cmd.bBackward);
    Payload->SetBoolField(TEXT("left"), Cmd.bLeft);
    Payload->SetBoolField(TEXT("right"), Cmd.bRight);
    Payload->SetNumberField(TEXT("analogX"), FMath::Clamp(Cmd.AnalogX, -1.0f, 1.0f));
    Payload->SetNumberField(TEXT("analogZ"), FMath::Clamp(Cmd.AnalogZ, -1.0f, 1.0f));
    Payload->SetBoolField(TEXT("sprint"), Cmd.bSprint);
    Payload->SetBoolField(TEXT("crouch"), Cmd.bCrouch);
    Payload->SetBoolField(TEXT("prone"), Cmd.bProne);
    Payload->SetBoolField(TEXT("jump"), Cmd.bJump);
    Payload->SetBoolField(TEXT("ads"), Cmd.bAds);
    Payload->SetNumberField(TEXT("yaw"), Cmd.YawRad);
    Payload->SetNumberField(TEXT("pitch"), FMath::Clamp(Cmd.PitchRad, -1.52f, 1.52f));
    Payload->SetNumberField(TEXT("weaponSlot"), FMath::Clamp(Cmd.WeaponSlot, 0, 2));
    SendColyseusRoomDataJson(TEXT("combat:input"), Payload);
}

void UVanguardColyseusClientSubsystem::SendCombatFire(
    int32 Seq,
    const FString& ShotId,
    float YawRad,
    float PitchRad,
    bool bAds,
    FName WeaponId)
{
    TSharedRef<FJsonObject> Payload = MakeShared<FJsonObject>();
    Payload->SetNumberField(TEXT("seq"), FMath::Max(0, Seq));
    Payload->SetStringField(TEXT("shotId"), ShotId);
    Payload->SetNumberField(TEXT("yaw"), YawRad);
    Payload->SetNumberField(TEXT("pitch"), FMath::Clamp(PitchRad, -1.52f, 1.52f));
    Payload->SetBoolField(TEXT("ads"), bAds);
    Payload->SetStringField(TEXT("weaponId"), WeaponId.ToString());
    SendColyseusRoomDataJson(TEXT("combat:fire"), Payload);
}

void UVanguardColyseusClientSubsystem::SendVehicleDrive(const FVanguardColyseusVehicleDriveCmd& Cmd)
{
    TSharedRef<FJsonObject> Payload = MakeShared<FJsonObject>();
    Payload->SetNumberField(TEXT("seq"), FMath::Max(0, Cmd.Seq));
    Payload->SetNumberField(TEXT("dt"), FMath::Clamp(Cmd.DeltaTime, 0.004f, 0.08f));
    Payload->SetNumberField(TEXT("throttle"), FMath::Clamp(Cmd.Throttle, -1.0f, 1.0f));
    Payload->SetNumberField(TEXT("steer"), FMath::Clamp(Cmd.Steer, -1.0f, 1.0f));
    Payload->SetNumberField(TEXT("strafe"), FMath::Clamp(Cmd.Strafe, -1.0f, 1.0f));
    Payload->SetBoolField(TEXT("ascend"), Cmd.bAscend);
    Payload->SetBoolField(TEXT("descend"), Cmd.bDescend);
    Payload->SetBoolField(TEXT("boost"), Cmd.bBoost);
    Payload->SetBoolField(TEXT("handbrake"), Cmd.bHandbrake);
    Payload->SetNumberField(TEXT("turretYaw"), Cmd.TurretYawRad);
    Payload->SetNumberField(TEXT("cannonPitch"), FMath::Clamp(Cmd.CannonPitchRad, -1.52f, 1.52f));
    SendColyseusRoomDataJson(TEXT("vehicle:drive"), Payload);
}

void UVanguardColyseusClientSubsystem::SendArtilleryFire(
    const FString& StrikeId,
    float TargetWorldXCm,
    float TargetWorldYCm)
{
    // Convert UE5 centimeters back to Colyseus meters (Right-Handed Three.js X/Z)
    const float TargetMetersX = FMath::Clamp(TargetWorldXCm / 100.0f, -2500.0f, 2500.0f);
    const float TargetMetersZ = FMath::Clamp(TargetWorldYCm / 100.0f, -2500.0f, 2500.0f);

    TSharedRef<FJsonObject> Payload = MakeShared<FJsonObject>();
    Payload->SetStringField(TEXT("strikeId"), StrikeId);
    Payload->SetNumberField(TEXT("targetX"), TargetMetersX);
    Payload->SetNumberField(TEXT("targetZ"), TargetMetersZ);
    SendColyseusRoomDataJson(TEXT("artillery:fire"), Payload);
}

FVanguardNetTelemetrySnapshot UVanguardColyseusClientSubsystem::GetTelemetrySnapshot() const
{
    FVanguardNetTelemetrySnapshot Out;
    Out.LastRttMs = LastRttMs;
    Out.JitterMs = RunningJitterMs;
    Out.PacketsSent = PacketsSent;
    Out.PacketsReceived = PacketsReceived;
    Out.SchemaPatchFramesReceived = SchemaPatchFramesReceived;
    Out.ProtocolDecodeErrors = ProtocolDecodeErrors;

    const double ElapsedSec = FMath::Max(0.001, FPlatformTime::Seconds() - SessionStartSeconds);
    Out.TxKilobytesPerSec = static_cast<float>((static_cast<double>(TotalBytesSent) / 1024.0) / ElapsedSec);
    Out.RxKilobytesPerSec = static_cast<float>((static_cast<double>(TotalBytesReceived) / 1024.0) / ElapsedSec);

    if (RttSamplesMs.Num() > 0)
    {
        float Sum = 0.0f;
        for (float V : RttSamplesMs)
        {
            Sum += V;
        }
        Out.AvgRttMs = Sum / static_cast<float>(RttSamplesMs.Num());

        TArray<float> Sorted = RttSamplesMs;
        Sorted.Sort();
        const int32 P95Idx = FMath::Clamp(FMath::FloorToInt(Sorted.Num() * 0.95f), 0, Sorted.Num() - 1);
        Out.P95RttMs = Sorted[P95Idx];
    }
    return Out;
}

FString UVanguardColyseusClientSubsystem::ExportTelemetryCsv() const
{
    const FVanguardNetTelemetrySnapshot Snap = GetTelemetrySnapshot();
    const FString Dir = FPaths::ProjectSavedDir() / TEXT("Profiling");
    IFileManager::Get().MakeDirectory(*Dir, true);
    const FString FilePath = Dir / FString::Printf(TEXT("ColyseusEval_%s.csv"), *FDateTime::UtcNow().ToString(TEXT("%Y%m%d_%H%M%S")));

    const FString Csv = FString::Printf(
        TEXT("last_rtt_ms,avg_rtt_ms,p95_rtt_ms,jitter_ms,tx_kbps,rx_kbps,packets_sent,packets_recv,schema_patches,decode_errors\n")
        TEXT("%.2f,%.2f,%.2f,%.2f,%.2f,%.2f,%d,%d,%d,%d\n"),
        Snap.LastRttMs,
        Snap.AvgRttMs,
        Snap.P95RttMs,
        Snap.JitterMs,
        Snap.TxKilobytesPerSec,
        Snap.RxKilobytesPerSec,
        Snap.PacketsSent,
        Snap.PacketsReceived,
        Snap.SchemaPatchFramesReceived,
        Snap.ProtocolDecodeErrors
    );
    FFileHelper::SaveStringToFile(Csv, *FilePath);
    return FilePath;
}
