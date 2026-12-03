"""
Unreal Engine 5 Editor Python Script — Phase 6 Eastern Bago GIS Importer.
Reads `ImportStaging/EasternBago/BagoEast_UE5_Manifest.json` and imports:
  - Roads, Railways, Water/Lakes, Landmarks, and all 23 World Partition Building Cells (.glb)
    into `/Game/Maps/EasternBago/` (UE5 Interchange automatically converts glTF Y-Up m -> UE5 Z-Up cm).
  - Enables Nanite selectively on the 23 opaque Building Cells & Landmarks (never on Water).
  - Prints exact UE5 Landscape Location & Scale parameters for `BagoEast_Landscape_16bit.png`.
"""

from __future__ import annotations

import json
from pathlib import Path

try:
    import unreal  # type: ignore[import-not-found]
except ImportError:
    unreal = None


def import_glb(src_path: Path, dest_folder: str, enable_nanite: bool) -> None:
    if unreal is None:
        return
    task = unreal.AssetImportTask()
    task.filename = str(src_path.resolve())
    task.destination_path = dest_folder
    task.destination_name = src_path.stem
    task.replace_existing = True
    task.automated = True
    task.save = True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])

    if enable_nanite:
        asset_path = f"{dest_folder}/{src_path.stem}"
        mesh = unreal.EditorAssetLibrary.load_asset(asset_path)
        if isinstance(mesh, unreal.StaticMesh):
            ns = mesh.get_editor_property("nanite_settings")
            ns.enabled = True
            mesh.set_editor_property("nanite_settings", ns)
            unreal.EditorAssetLibrary.save_loaded_asset(mesh)


def main() -> None:
    project_dir = Path(unreal.Paths.project_dir()) if unreal else Path(__file__).resolve().parent.parent
    bago_dir = project_dir / "ImportStaging" / "EasternBago"
    manifest_path = bago_dir / "BagoEast_UE5_Manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    if unreal is None:
        print(
            f"[DRY RUN] Eastern Bago UE5 importer valid: "
            f"{len(manifest['layers']['buildings_world_partition_cells'])} building cells, "
            f"{len(manifest['verified_landmarks'])} landmarks, "
            f"landscape={manifest['landscape']['heightmap_png']}"
        )
        return

    import_glb(bago_dir / manifest["layers"]["roads"]["glb"], "/Game/Maps/EasternBago/Roads", False)
    import_glb(bago_dir / manifest["layers"]["railways"]["glb"], "/Game/Maps/EasternBago/Railways", False)
    import_glb(bago_dir / manifest["layers"]["water"]["glb"], "/Game/Maps/EasternBago/Water", False)
    import_glb(bago_dir / manifest["layers"]["landmarks"]["glb"], "/Game/Maps/EasternBago/Landmarks", True)

    for cell in manifest["layers"]["buildings_world_partition_cells"]:
        import_glb(bago_dir / cell["glb"], "/Game/Maps/EasternBago/Buildings", True)

    ls = manifest["landscape"]
    unreal.log(
        f"[VanguardGIS] Import Landscape '{ls['heightmap_png']}' at "
        f"Location={ls['ue5_landscape_location_cm']} Scale={ls['ue5_landscape_scale']}"
    )


if __name__ == "__main__":
    main()
