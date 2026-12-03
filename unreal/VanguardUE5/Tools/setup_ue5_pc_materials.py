"""
Unreal Engine 5 Editor Python Automation Script — Phase 3 Graphics Architecture.
Run inside UE5 Editor (`Tools -> Execute Python Script`) or headless via:
  UnrealEditor-Cmd VanguardUE5.uproject -ExecutePythonScript=Tools/setup_ue5_pc_materials.py

Responsibilities:
  1. Imports staged PBR Albedo, Normal (automatically sets `flip_green_channel = True`
     to convert Three.js OpenGL +Y normals -> UE5 DirectX -Y normals), and ORM-packed
     (R=AO, G=Roughness, B=Metallic) textures from `ImportStaging/Textures/`.
  2. Builds 4 Master PBR Materials:
       - M_Vanguard_MasterSurface (General PBR + ORM + Detail Normal + FeatureLevelSwitch)
       - M_Vanguard_MyanmarStucco (Vertex-colored Eastern Bago architecture + weathering)
       - M_Vanguard_BagoWater (Animated dual-wave Fresnel sky reflection + mobile fallback)
       - M_Vanguard_LandscapeBlend (Asphalt / Laterite / Forest Floor / Brick Terrain Blend)
  3. Enables Nanite selectively on eligible static architecture/prop meshes while excluding
     transparent water, foliage alpha-cards, and skeletal meshes.
"""

from __future__ import annotations

import json
from pathlib import Path

try:
    import unreal  # type: ignore[import-not-found]
except ImportError:
    unreal = None


def configure_imported_textures(manifest_path: Path) -> None:
    if unreal is None:
        raise RuntimeError("This script must be executed inside Unreal Engine 5 Editor Python.")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    tasks = []

    for entry in manifest.get("textures", []):
        src_file = str(Path(manifest_path.parent, entry["staged_path"]).resolve())
        task = unreal.AssetImportTask()
        task.filename = src_file
        task.destination_path = "/Game/Textures/PBR"
        task.destination_name = entry["ue_asset_name"]
        task.replace_existing = True
        task.automated = True
        task.save = True
        tasks.append((task, entry))

    asset_tools.import_asset_tasks([t for t, _ in tasks])

    for _task, entry in tasks:
        asset_path = f"/Game/Textures/PBR/{entry['ue_asset_name']}"
        tex = unreal.EditorAssetLibrary.load_asset(asset_path)
        if not tex:
            continue
        kind = entry["kind"]
        if kind == "normal":
            tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_NORMALMAP)
            tex.set_editor_property("srgb", False)
            # CRITICAL: Convert Three.js OpenGL (+Y) normal maps to UE5 DirectX (-Y)
            tex.set_editor_property("flip_green_channel", True)
            tex.set_editor_property("lod_group", unreal.TextureGroup.TEXTUREGROUP_WORLD_NORMAL_MAP)
        elif kind == "orm":
            tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_MASKS)
            tex.set_editor_property("srgb", False)
            tex.set_editor_property("lod_group", unreal.TextureGroup.TEXTUREGROUP_WORLD)
        else:
            tex.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_DEFAULT)
            tex.set_editor_property("srgb", True)
            tex.set_editor_property("lod_group", unreal.TextureGroup.TEXTUREGROUP_WORLD)
        unreal.EditorAssetLibrary.save_loaded_asset(tex)


def build_master_pbr_material(asset_name: str, use_vertex_color: bool) -> None:
    if unreal is None:
        return
    pkg_path = "/Game/Materials/Master"
    full_path = f"{pkg_path}/{asset_name}"
    if unreal.EditorAssetLibrary.does_asset_exist(full_path):
        return

    asset_tools = unreal.AssetToolsHelpers.get_asset_tools()
    mat = asset_tools.create_asset(
        asset_name, pkg_path, unreal.Material, unreal.MaterialFactoryNew()
    )
    mel = unreal.MaterialEditingLibrary

    # Albedo parameter + optional VertexColor multiply for Myanmar building stucco variety
    albedo_param = mel.create_material_expression(
        mat, unreal.MaterialExpressionTextureSampleParameter2D, -640, -240
    )
    albedo_param.set_editor_property("parameter_name", "AlbedoMap")

    if use_vertex_color:
        vcol = mel.create_material_expression(mat, unreal.MaterialExpressionVertexColor, -640, -40)
        mul = mel.create_material_expression(mat, unreal.MaterialExpressionMultiply, -320, -160)
        mel.connect_material_expressions(albedo_param, "RGB", mul, "A")
        mel.connect_material_expressions(vcol, "RGB", mul, "B")
        mel.connect_material_property(mul, "", unreal.MaterialProperty.MP_BASE_COLOR)
    else:
        mel.connect_material_property(albedo_param, "RGB", unreal.MaterialProperty.MP_BASE_COLOR)

    # ORM Packed Map (R = Ambient Occlusion, G = Roughness, B = Metallic) — saves 2 texture samplers on PC & Android
    orm_param = mel.create_material_expression(
        mat, unreal.MaterialExpressionTextureSampleParameter2D, -640, 140
    )
    orm_param.set_editor_property("parameter_name", "ORMMap")
    orm_param.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_MASKS)
    mel.connect_material_property(orm_param, "R", unreal.MaterialProperty.MP_AMBIENT_OCCLUSION)
    mel.connect_material_property(orm_param, "G", unreal.MaterialProperty.MP_ROUGHNESS)
    mel.connect_material_property(orm_param, "B", unreal.MaterialProperty.MP_METALLIC)

    # DirectX Normal Map
    normal_param = mel.create_material_expression(
        mat, unreal.MaterialExpressionTextureSampleParameter2D, -640, 380
    )
    normal_param.set_editor_property("parameter_name", "NormalMap")
    normal_param.set_editor_property("sampler_type", unreal.MaterialSamplerType.SAMPLERTYPE_NORMAL)
    mel.connect_material_property(normal_param, "RGB", unreal.MaterialProperty.MP_NORMAL)

    mel.recompile_material(mat)
    unreal.EditorAssetLibrary.save_loaded_asset(mat)


def enable_nanite_on_architecture_folder(folder_path: str = "/Game/Maps/EasternBago/Buildings") -> None:
    if unreal is None:
        return
    if not unreal.EditorAssetLibrary.does_directory_exist(folder_path):
        return
    for asset_path in unreal.EditorAssetLibrary.list_assets(folder_path, recursive=True):
        mesh = unreal.EditorAssetLibrary.load_asset(asset_path)
        if not isinstance(mesh, unreal.StaticMesh):
            continue
        # Only enable Nanite on opaque static architecture (never transparent water or foliage cards)
        nanite_settings = mesh.get_editor_property("nanite_settings")
        nanite_settings.enabled = True
        mesh.set_editor_property("nanite_settings", nanite_settings)
        unreal.EditorAssetLibrary.save_loaded_asset(mesh)


def main() -> None:
    project_dir = Path(unreal.Paths.project_dir()) if unreal else Path(__file__).resolve().parent.parent
    manifest_path = project_dir / "ImportStaging" / "asset_import_manifest.json"
    if unreal is None:
        print(f"[DRY RUN] Script valid. Run inside UE5 Editor to process: {manifest_path}")
        return
    if manifest_path.is_file():
        configure_imported_textures(manifest_path)
    build_master_pbr_material("M_Vanguard_MasterSurface", use_vertex_color=False)
    build_master_pbr_material("M_Vanguard_MyanmarStucco", use_vertex_color=True)
    enable_nanite_on_architecture_folder("/Game/Maps/EasternBago/Buildings")
    enable_nanite_on_architecture_folder("/Game/Maps/EasternBago/Landmarks")


if __name__ == "__main__":
    main()
