#pragma once

#include "CoreMinimal.h"
#include "Engine/DataTable.h"
#include "Subsystems/WorldSubsystem.h"
#include "VanguardBagoMapSubsystem.generated.h"

/** Verified real OpenStreetMap Eastern Bago road record imported from `DT_BagoRealRoads.json`. */
USTRUCT(BlueprintType)
struct VANGUARDWORLD_API FVanguardBagoRoadRow : public FTableRowBase
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    FString OsmName;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    FString HighwayClass;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    FString NameEn;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    FString NameMm;

    /** Label anchor in UE5 Left-Handed Z-Up Centimeters (+X=East, +Y=South). */
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    FVector2D LabelPosCm = FVector2D::ZeroVector;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    float AngleRad = 0.0f;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    float LengthMeters = 0.0f;
};

/** Verified real OpenStreetMap Eastern Bago lake/moat record imported from `DT_BagoRealLakes.json`. */
USTRUCT(BlueprintType)
struct VANGUARDWORLD_API FVanguardBagoLakeRow : public FTableRowBase
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    int64 OsmId = 0;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    FString WaterKind = TEXT("lake");

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    FString NameEn;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    FString NameMm;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    FVector2D CentroidPosCm = FVector2D::ZeroVector;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "GIS")
    float AreaSqMeters = 0.0f;
};

/**
 * Eastern Bago GIS World Subsystem (EPSG:32646 origin, verified road names, lakes, and required ODbL/ESA/MIMU attributions).
 */
UCLASS()
class VANGUARDWORLD_API UVanguardBagoMapSubsystem : public UWorldSubsystem
{
    GENERATED_BODY()

public:
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Vanguard|GIS")
    TObjectPtr<UDataTable> BagoRoadsTable = nullptr;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Vanguard|GIS")
    TObjectPtr<UDataTable> BagoLakesTable = nullptr;

    UFUNCTION(BlueprintPure, Category = "Vanguard|GIS")
    bool SampleNearestBagoRoadName(const FVector& WorldPosCm, float MaxDistMeters, FString& OutNameEn, FString& OutNameMm) const;

    UFUNCTION(BlueprintPure, Category = "Vanguard|GIS")
    static TArray<FString> GetRequiredGisAttributions();
};
