#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "IWebSocket.h"
#include "VanguardMultiplayerTypes.h"
#include "VanguardColyseusClientSubsystem.generated.h"

DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(
    FOnVanguardColyseusRoomReserved,
    bool, bSuccess,
    const FVanguardSeatReservationDto&, Reservation,
    const FString&, ErrorMessage
);

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(
    FOnVanguardColyseusSocketStateChanged,
    bool, bConnected,
    const FString&, StatusDetail
);

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(
    FOnVanguardNetTelemetryUpdated,
    const FVanguardNetTelemetrySnapshot&, Telemetry
);

/**
 * Phase 8 Colyseus 0.16 Evaluation Subsystem for Unreal Engine 5.
 *
 * Validates HTTP JWT seat reservation (`/api/mp/rooms/create`, `/api/mp/rooms/join-by-code`),
 * raw UE5 `IWebSocket` binary protocol framing (`Protocol.JOIN_ROOM=10`, `ROOM_DATA=13`,
 * `ROOM_STATE=14`, `ROOM_STATE_PATCH=15`), combat/vehicle/artillery event dispatch,
 * and quantitative RTT / jitter / bandwidth telemetry.
 *
 * Strictly enforces the single-authoritative-simulation guard: refuses activation whenever
 * Unreal Dedicated Server replication (`NM_Client` / `NM_DedicatedServer`) is active.
 */
UCLASS()
class VANGUARDNETWORKING_API UVanguardColyseusClientSubsystem : public UGameInstanceSubsystem
{
    GENERATED_BODY()

public:
    virtual void Initialize(FSubsystemCollectionBase& Collection) override;
    virtual void Deinitialize() override;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Colyseus")
    FOnVanguardColyseusRoomReserved OnRoomReserved;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Colyseus")
    FOnVanguardColyseusSocketStateChanged OnSocketStateChanged;

    UPROPERTY(BlueprintAssignable, Category = "Vanguard|Colyseus")
    FOnVanguardNetTelemetryUpdated OnTelemetryUpdated;

    /** Returns true ONLY if no Unreal Dedicated Server replication session is active. */
    UFUNCTION(BlueprintPure, Category = "Vanguard|Colyseus")
    bool CanActivateColyseusBridge() const;

    UFUNCTION(BlueprintPure, Category = "Vanguard|Colyseus")
    EVanguardAuthorityMode GetActiveAuthorityMode() const { return ActiveAuthorityMode; }

    /** Calls POST /api/mp/rooms/create with Bearer JWT and opens Colyseus WS upon reservation. */
    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    void CreatePrivateRoomAndConnect(
        const FString& Mode = TEXT("DUEL_1V1"),
        const FString& MapId = TEXT("bago_east"),
        const FString& PreferredTeam = TEXT("EAO")
    );

    /** Calls POST /api/mp/rooms/join-by-code with Bearer JWT and opens Colyseus WS upon reservation. */
    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    void JoinRoomByCodeAndConnect(const FString& RoomCode, const FString& PreferredTeam = TEXT("TATMADAW"));

    /** Connects directly to an existing Colyseus seat reservation over IWebSocket. */
    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    bool ConnectWithReservation(const FVanguardSeatReservationDto& Reservation);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    void Disconnect();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    void SendPingProbe();

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    void SendCombatInput(const FVanguardColyseusInputCmd& Cmd);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    void SendCombatFire(int32 Seq, const FString& ShotId, float YawRad, float PitchRad, bool bAds, FName WeaponId);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    void SendVehicleDrive(const FVanguardColyseusVehicleDriveCmd& Cmd);

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    void SendArtilleryFire(const FString& StrikeId, float TargetWorldXCm, float TargetWorldYCm);

    UFUNCTION(BlueprintPure, Category = "Vanguard|Colyseus")
    FVanguardNetTelemetrySnapshot GetTelemetrySnapshot() const;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Colyseus")
    FString ExportTelemetryCsv() const;

private:
    static constexpr uint8 ColyseusProtoJoinRoom = 10;
    static constexpr uint8 ColyseusProtoError = 11;
    static constexpr uint8 ColyseusProtoLeaveRoom = 12;
    static constexpr uint8 ColyseusProtoRoomData = 13;
    static constexpr uint8 ColyseusProtoRoomState = 14;
    static constexpr uint8 ColyseusProtoRoomStatePatch = 15;

    FString ColyseusHttpBaseUrl = TEXT("http://127.0.0.1:2567/api/mp");
    FString ColyseusWsBaseUrl = TEXT("ws://127.0.0.1:2567");
    EVanguardAuthorityMode ActiveAuthorityMode = EVanguardAuthorityMode::OfflineSolo;

    TSharedPtr<IWebSocket> ActiveSocket;
    FVanguardSeatReservationDto ActiveReservation;
    bool bJoinAcked = false;

    double SessionStartSeconds = 0.0;
    double LastPingSentSeconds = 0.0;
    uint64 TotalBytesSent = 0;
    uint64 TotalBytesReceived = 0;
    int32 PacketsSent = 0;
    int32 PacketsReceived = 0;
    int32 SchemaPatchFramesReceived = 0;
    int32 ProtocolDecodeErrors = 0;
    float LastRttMs = 0.0f;
    float RunningJitterMs = 0.0f;
    TArray<float> RttSamplesMs;

    void HandleReservationHttpResponse(FHttpResponsePtr Response, bool bConnected);
    void HandleRawWsFrame(const void* Data, SIZE_T Size, SIZE_T BytesRemaining);
    void SendColyseusRoomDataJson(const FString& MessageType, const TSharedRef<FJsonObject>& Payload);
    static void AppendMsgPackString(TArray<uint8>& OutBuf, const FString& Str);
};
