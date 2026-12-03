#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "VanguardHomingMissile.generated.h"

/**
 * Physical FIM-92 Stinger Homing SAM Projectile:
 * - 0.16s safe tube-clearance boost
 * - Proportional-navigation lead pursuit (145 m/s, 4.2 rad/s turn rate)
 * - 4.8m IR proximity fuse detonation + radial blast damage (760 base -> ~1026 vs helicopters)
 */
UCLASS()
class VANGUARDWEAPONS_API AVanguardHomingMissile : public AActor
{
    GENERATED_BODY()

public:
    AVanguardHomingMissile();

    virtual void Tick(float DeltaTime) override;

    UFUNCTION(BlueprintCallable, Category = "Vanguard|Missile")
    void LaunchMissile(const FVector& InitialDirection, AActor* InLockedTarget, float InDamage = 760.0f, float InSplashRadiusMeters = 11.0f);

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Missile")
    FVector CurrentVelocityCm = FVector::ZeroVector;

    UPROPERTY(BlueprintReadOnly, Category = "Vanguard|Missile")
    TWeakObjectPtr<AActor> LockedTarget;

private:
    float AgeSec = 0.0f;
    float MaxLifetimeSec = 8.0f;
    float ProximityFuseCm = 480.0f;
    float BaseDamage = 760.0f;
    float SplashRadiusCm = 1100.0f;
    bool bDetonated = false;

    void DetonateAt(const FVector& ImpactLocation);
};
