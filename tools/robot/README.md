# Peinture du robot

`www/models/robot_color.jpg` et `robot_mask.png` sont calculées d'après `robot.glb`.

    pip install numpy scipy opencv-python-headless trimesh embreex
    cd tools/robot && python3 bake.py && python3 paint.py

- `bake.py` : positions, normales, ombres de contact et courbure dans l'espace de la texture (`maps.npz`).
- `paint.py` : livrée (bandes, joints, visière, dorsal X-9, gyrophare). Aperçu : `paint.png`.
- `classes.png` : zones de la texture d'origine (blanc, gris, sombre, équipe, cyan, rouge, orange).

Le matériau (couleur d'équipe, reflets, lumières) est dans `G.robotMat`, `www/js/core.js`.
