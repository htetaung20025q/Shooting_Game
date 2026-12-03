#pragma once

#include "CoreMinimal.h"
#include "Engine/GameInstance.h"
#include "GameFramework/GameModeBase.h"
#include "VanguardTypes.h"
#include "VanguardGameInstance.generated.h"

UCLASS()
class VANGUARDCORE_API UVanguardGameInstance : public UGameInstance
{
    GENERATED_BODY()

public:
    UPROPERTY(BlueprintReadWrite, Category = "Vanguard|Session")
    FString AccessTokenJwt;

    UPROPERTY(BlueprintReadWrite, Category = "Vanguard|Session")
    FString PlayerUserId;

    UPROPERTY(BlueprintReadWrite, Category = "Vanguard|Session")
    FString PlayerCallsign = TEXT("OPERATOR");

    UPROPERTY(BlueprintReadWrite, Category = "Vanguard|Preferences")
    EVanguardLanguageMode LanguageMode = EVanguardLanguageMode::EN_MM;

    UPROPERTY(BlueprintReadWrite, Category = "Vanguard|Loadout")
    FName PrimaryWeaponId = TEXT("ma1_carbine");

    UPROPERTY(BlueprintReadWrite, Category = "Vanguard|Loadout")
    FName SecondaryWeaponId = TEXT("usp45_pistol");

    UPROPERTY(BlueprintReadWrite, Category = "Vanguard|Loadout")
    FName HeavyWeaponId = TEXT("stinger_manpads");

    UFUNCTION(BlueprintPure, Category = "Vanguard|Platform")
    static bool IsMobilePlatform();
};

UCLASS()
class VANGUARDCORE_API AVanguardGameModeBase : public AGameModeBase
{
    GENERATED_BODY()

public:
    AVanguardGameModeBase();
};
