# Chars, hélico, zeppelin et bolide

`www/models/{tank,heavy,heli,fort,car}.glb` avec leurs `_color.jpg` et `_mask.png` (mêmes conventions que `tools/robot`).

    pip install numpy scipy opencv-python-headless trimesh embreex xatlas
    cd tools/units && mkdir -p src
    for m in tank heavy car; do git show 1910746:www/models/$m.glb > src/$m.glb; done   # modèles d'origine
    python3 prep.py tank heavy car && python3 heli.py && python3 fort.py && python3 prep_sculpt.py heli fort && python3 paint.py

- `heli.py`, `fort.py` : modèles sculptés par sections avec `sculpt.py` (avant +z).
- `prep*.py` : dépliage de la texture, ombres de contact, arêtes.
- `paint.py` : livrées. Aperçus : `<modèle>_paint.png`.
