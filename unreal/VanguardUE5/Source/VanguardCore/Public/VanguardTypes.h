#pragma once

#include "CoreMinimal.h"
#include "Engine/DataTable.h"
#include "VanguardTypes.generated.h"

UENUM(BlueprintType)
enum class EVanguardFaction : uint8
{
    Tatmadaw UMETA(DisplayName = "Tatmadaw (Myanmar Army)"),
    EAO      UMETA(DisplayName = "EAO (Ethnic Armed Organization)")
};

UENUM(BlueprintType)
enum class EVanguardLanguageMode : uint8
{
    EN_MM UMETA(DisplayName = "Bilingual (EN / Myanmar)"),
    MM    UMETA(DisplayName = "Myanmar Only"),
    EN    UMETA(DisplayName = "English Only")
};

UENUM(BlueprintType)
enum class EVanguardStance : uint8
{
    Stand  UMETA(DisplayName = "Stand"),
    Crouch UMETA(DisplayName = "Crouch"),
    Prone  UMETA(DisplayName = "Prone"),
    Sprint UMETA(DisplayName = "Sprint")
};

UENUM(BlueprintType)
enum class EVanguardWeaponCategory : uint8
{
    AssaultRifle    UMETA(DisplayName = "Assault Rifle"),
    LightMachineGun UMETA(DisplayName = "Light Machine Gun"),
    SubmachineGun   UMETA(DisplayName = "Submachine Gun"),
    SniperRifle     UMETA(DisplayName = "Sniper Rifle"),
    Shotgun         UMETA(DisplayName = "Shotgun"),
    Sidearm         UMETA(DisplayName = "Sidearm"),
    HeavyLauncher   UMETA(DisplayName = "Heavy Launcher")
};

UENUM(BlueprintType)
enum class EVanguardProjectileType : uint8
{
    Hitscan       UMETA(DisplayName = "Hitscan"),
    Rocket        UMETA(DisplayName = "Rocket"),
    Grenade       UMETA(DisplayName = "Grenade"),
    Drone         UMETA(DisplayName = "UAV Bomber Drone"),
    HomingMissile UMETA(DisplayName = "IR Homing SAM Missile")
};

UENUM(BlueprintType)
enum class EVanguardVehicleType : uint8
{
    MilitaryTruck UMETA(DisplayName = "Tatmadaw 6x6 Troop Carrier"),
    FordRaptor    UMETA(DisplayName = "Tactical 4x4 Pickup"),
    APC           UMETA(DisplayName = "Armored Personnel Carrier"),
    Tank          UMETA(DisplayName = "Main Battle Tank 105mm"),
    Helicopter    UMETA(DisplayName = "UH-60 Armed Helicopter")
};

UENUM(BlueprintType)
enum class EVanguardSquadCommand : uint8
{
    Follow  UMETA(DisplayName = "Follow"),
    Hold    UMETA(DisplayName = "Hold Position"),
    Regroup UMETA(DisplayName = "Regroup")
};

UENUM(BlueprintType)
enum class EVanguardTargetLockStatus : uint8
{
    Idle      UMETA(DisplayName = "Idle"),
    Scanning  UMETA(DisplayName = "Scanning"),
    Acquiring UMETA(DisplayName = "Acquiring Lock"),
    Locked    UMETA(DisplayName = "Locked")
};

/**
 * DataTable Row mirroring `shared/weaponSpecs.ts` (all 21 VANGUARD weapons including `stinger_manpads`).
 */
USTRUCT(BlueprintType)
struct VANGUARDCORE_API FVanguardWeaponSpecRow : public FTableRowBase
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Identity")
    FName WeaponId = NAME_None;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Identity")
    FText DisplayName;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Identity")
    EVanguardWeaponCategory Category = EVanguardWeaponCategory::AssaultRifle;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Identity")
    FString Caliber;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ballistics")
    EVanguardProjectileType ProjectileType = EVanguardProjectileType::Hitscan;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ballistics")
    float BaseDamage = 36.0f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ballistics")
    float HeadshotMultiplier = 2.5f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ballistics")
    float LimbMultiplier = 0.8f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ballistics")
    float RPM = 650.0f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ammo")
    int32 MagazineSize = 30;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ammo")
    int32 MaxReserveAmmo = 150;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ammo")
    float ReloadDurationSec = 2.25f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Range")
    float EffectiveRangeMeters = 65.0f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Range")
    float MaxRangeMeters = 180.0f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ballistics")
    int32 Pellets = 1;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Ordnance")
    float SplashRadiusMeters = 0.0f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "LockOn")
    float LockOnRangeMeters = 0.0f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "LockOn")
    float LockOnDurationSec = 0.0f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "LockOn")
    float LockOnConeDeg = 0.0f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Progression")
    int32 UnlockLevel = 1;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Progression")
    int32 UnlockCostCredits = 0;
};

/**
 * Deterministic Coordinate Conversion between VANGUARD Browser GIS / Three.js
 * (Right-Handed Y-Up Meters: +X=East, -Z=North, +Y=Elevation) and Unreal Engine 5
 * (Left-Handed Z-Up Centimeters: +X=East, +Y=South, +Z=Elevation, 100 uu = 1 m).
 */
namespace VanguardCoords
{
    inline constexpr double MetersToUnrealCm = 100.0;
    inline constexpr double UnrealCmToMeters = 0.01;

    inline FVector FromThreeJsMeters(double ThreeX, double ThreeY, double ThreeZ)
    {
        return FVector(
            ThreeX * MetersToUnrealCm,
            ThreeZ * MetersToUnrealCm,
            ThreeY * MetersToUnrealCm
        );
    }

    inline FVector ToThreeJsMeters(const FVector& UnrealCm)
    {
        return FVector(
            UnrealCm.X * UnrealCmToMeters,
            UnrealCm.Z * UnrealCmToMeters,
            UnrealCm.Y * UnrealCmToMeters
        );
    }

    /** Eastern Bago EPSG:32646 (UTM 46N) origin matching `data/gis/bago_east/gis_summary.json`. */
    inline constexpr double BagoOriginUtmEasting = 870852.0;
    inline constexpr double BagoOriginUtmNorthing = 1920011.0;
    inline constexpr double BagoDemDatumBaseMeters = 4.37;

    inline FVector FromBagoUtm46N(double Easting, double Northing, double ElevMeters)
    {
        const double LocalEastM = Easting - BagoOriginUtmEasting;
        const double LocalSouthM = -(Northing - BagoOriginUtmNorthing);
        const double LocalUpM = ElevMeters - BagoDemDatumBaseMeters;
        return FVector(
            LocalEastM * MetersToUnrealCm,
            LocalSouthM * MetersToUnrealCm,
            LocalUpM * MetersToUnrealCm
        );
    }
}
