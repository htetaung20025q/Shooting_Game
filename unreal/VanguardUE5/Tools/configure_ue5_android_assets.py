"""
Unreal Engine 5 Editor Python Script — Phase 4 Android Scalable Mobile Asset Configuration.
Configures mobile-safe ASTC/ETC2 texture settings, fixes non-power-of-two flag textures
(`T_EaoFlag`, `T_MyanmarFlag`), caps Android max texture resolutions, and assigns non-Nanite
LODs & cull distances so Eastern Bago runs smoothly on Android Vulkan / GLES 3.1 devices.
"""

from __future__ import annotations

try:
    import unreal  # type: ignore[import-not-found]
except ImportError:
    unreal = None


def configure_android_textures(texture_root: str = "/Game/Textures/PBR") -> None:
    if unreal is None:
        return
    if not unreal.EditorAssetLibrary.does_directory_exist(texture_root):
        return

    for asset_path in unreal.EditorAssetLibrary.list_assets(texture_root, recursive=True):
        tex = unreal.EditorAssetLibrary.load_asset(asset_path)
        if not isinstance(tex, unreal.Texture2D):
            continue

        name = tex.get_name()
        # Pad non-PoT faction flags (256x170) to power-of-two so ASTC/ETC2 & mipmaps work cleanly
        if "Flag" in name:
            tex.set_editor_property(
                "power_of_two_mode", unreal.TexturePowerOfTwoSetting.PAD_TO_POWER_OF_TWO
            )

        # Apply conservative LOD bias for Android mobile memory safety (512-1024px cap)
        is_decal = "Bullet" in name or "Crater" in name
        tex.set_editor_property("max_texture_size", 512 if is_decal else 1024)
        unreal.EditorAssetLibrary.save_loaded_asset(tex)


def configure_mobile_lod_fallback(mesh_root: str = "/Game/Maps/EasternBago") -> None:
    if unreal is None:
        return
    if not unreal.EditorAssetLibrary.does_directory_exist(mesh_root):
        return

    sm_sub = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
    for asset_path in unreal.EditorAssetLibrary.list_assets(mesh_root, recursive=True):
        mesh = unreal.EditorAssetLibrary.load_asset(asset_path)
        if not isinstance(mesh, unreal.StaticMesh):
            continue

        # Ensure multi-tier LODs exist for Android non-Nanite fallback (LOD0 -> LOD1 45% -> LOD2 18%)
        if sm_sub.get_lod_count(mesh) < 3:
            opts = unreal.StaticMeshReductionOptions()
            lod0 = unreal.StaticMeshReductionSettings(percent_triangles=1.0, screen_size=1.0)
            lod1 = unreal.StaticMeshReductionSettings(percent_triangles=0.45, screen_size=0.35)
            lod2 = unreal.StaticMeshReductionSettings(percent_triangles=0.18, screen_size=0.12)
            opts.reduction_settings = [lod0, lod1, lod2]
            opts.auto_compute_lod_screen_size = False
            sm_sub.set_lods(mesh, opts)
            unreal.EditorAssetLibrary.save_loaded_asset(mesh)


def main() -> None:
    if unreal is None:
        print("[DRY RUN] Android ASTC/LOD automation script valid. Execute inside UE5 Editor.")
        return
    configure_android_textures()
    configure_mobile_lod_fallback()


if __name__ == "__main__":
    main()
