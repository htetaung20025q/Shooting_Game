#include "VanguardBagoMapSubsystem.h"
#include "VanguardTypes.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, VanguardWorld);

bool UVanguardBagoMapSubsystem::SampleNearestBagoRoadName(
    const FVector& WorldPosCm,
    float MaxDistMeters,
    FString& OutNameEn,
    FString& OutNameMm) const
{
    if (!BagoRoadsTable)
    {
        return false;
    }

    const FVector2D QueryCm(WorldPosCm.X, WorldPosCm.Y);
    const double MaxDistCm = static_cast<double>(MaxDistMeters) * VanguardCoords::MetersToUnrealCm;
    double BestDistSq = MaxDistCm * MaxDistCm;
    const FVanguardBagoRoadRow* BestRow = nullptr;

    BagoRoadsTable->ForeachRow<FVanguardBagoRoadRow>(
        TEXT("SampleNearestBagoRoadName"),
        [&](const FName& /*Key*/, const FVanguardBagoRoadRow& Row)
        {
            const double DistSq = FVector2D::DistSquared(QueryCm, Row.LabelPosCm);
            if (DistSq < BestDistSq)
            {
                BestDistSq = DistSq;
                BestRow = &Row;
            }
        }
    );

    if (!BestRow)
    {
        return false;
    }
    OutNameEn = BestRow->NameEn;
    OutNameMm = BestRow->NameMm;
    return true;
}

TArray<FString> UVanguardBagoMapSubsystem::GetRequiredGisAttributions()
{
    return {
        TEXT("© OpenStreetMap contributors (ODbL 1.0)"),
        TEXT("Copernicus DEM GLO-30 © DLR e.V. & Airbus Defence and Space (ESA / EU)"),
        TEXT("Geographic reference: Myanmar Information Management Unit (MIMU)")
    };
}
