#pragma once

#include "CoreMinimal.h"
#include "VanguardMultiplayerTypes.generated.h"

/**
 * Enforces the Phase 8 Master Plan invariant:
 * Exactly ONE authoritative match simulation may operate at any time.
 */
UENUM(BlueprintType)
enum class EVanguardAuthorityMode : uint8
{
    OfflineSolo            UMETA(DisplayName = "Offline Solo / Local"),
    ColyseusEvalBridge     UMETA(DisplayName = "Colyseus WebSocket Evaluation"),
    UnrealDedicatedServer  UMETA(DisplayName = "Unreal Dedicated Server (UDP Authoritative)")
};

USTRUCT(BlueprintType)
struct VANGUARDNETWORKING_API FVanguardSeatReservationDto
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly, Category = "Multiplayer")
    FString DbRoomId;

    UPROPERTY(BlueprintReadOnly, Category = "Multiplayer")
    FString ColyseusRoomId;

    UPROPERTY(BlueprintReadOnly, Category = "Multiplayer")
    FString RoomCode;

    UPROPERTY(BlueprintReadOnly, Category = "Multiplayer")
    FString Mode = TEXT("DUEL_1V1");

    UPROPERTY(BlueprintReadOnly, Category = "Multiplayer")
    FString ProcessId;

    UPROPERTY(BlueprintReadOnly, Category = "Multiplayer")
    FString SessionId;

    UPROPERTY(BlueprintReadOnly, Category = "Multiplayer")
    FString RoomEntryToken;

    UPROPERTY(BlueprintReadOnly, Category = "Multiplayer")
    int32 MaxPlayers = 2;
};

/**
 * Real-time Phase 8 network telemetry used to benchmark Colyseus (TCP/WS + MsgPack)
 * against the FPS Go/No-Go threshold (p95 RTT <= 75ms, jitter <= 15ms, 0 schema decode faults).
 */
USTRUCT(BlueprintType)
struct VANGUARDNETWORKING_API FVanguardNetTelemetrySnapshot
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    float LastRttMs = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    float AvgRttMs = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    float P95RttMs = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    float JitterMs = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    float TxKilobytesPerSec = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    float RxKilobytesPerSec = 0.0f;

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    int32 PacketsSent = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    int32 PacketsReceived = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    int32 SchemaPatchFramesReceived = 0;

    UPROPERTY(BlueprintReadOnly, Category = "Telemetry")
    int32 ProtocolDecodeErrors = 0;
};

USTRUCT(BlueprintType)
struct VANGUARDNETWORKING_API FVanguardColyseusInputCmd
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    int32 Seq = 1;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    float DeltaTime = 0.05f;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    bool bForward = false;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    bool bBackward = false;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    bool bLeft = false;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    bool bRight = false;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    float AnalogX = 0.0f;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    float AnalogZ = 0.0f;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    bool bSprint = false;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    bool bCrouch = false;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    bool bProne = false;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    bool bJump = false;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    bool bAds = false;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    float YawRad = 0.0f;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    float PitchRad = 0.0f;

    UPROPERTY(BlueprintReadWrite, Category = "Input")
    int32 WeaponSlot = 0;
};

USTRUCT(BlueprintType)
struct VANGUARDNETWORKING_API FVanguardColyseusVehicleDriveCmd
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    int32 Seq = 1;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    float DeltaTime = 0.05f;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    float Throttle = 0.0f;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    float Steer = 0.0f;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    float Strafe = 0.0f;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    bool bAscend = false;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    bool bDescend = false;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    bool bBoost = false;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    bool bHandbrake = false;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    float TurretYawRad = 0.0f;

    UPROPERTY(BlueprintReadWrite, Category = "Vehicle")
    float CannonPitchRad = 0.0f;
};
