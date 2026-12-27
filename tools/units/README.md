# Chars et hélico

`www/models/{tank,heavy,heli}.glb` avec leurs `_color.jpg` et `_mask.png` (mêmes conventions que `tools/robot`).

    pip install numpy scipy opencv-python-headless trimesh embreex xatlas
    cd tools/units && mkdir -p src
    git show 1910746:www/models/tank.glb > src/tank.glb && git show 1910746:www/models/heavy.glb > src/heavy.glb   # modèles d'origine
    python3 prep.py tank heavy && python3 heli.py && python3 prep_heli.py && python3 paint.py

- `heli.py` : modèle de l'hélico, sculpté par sections (avant +z).
- `prep*.py` : dépliage de la texture, ombres de contact, arêtes.
- `paint.py` : livrées. Aperçus : `<modèle>_paint.png`.
