export function shapeFor(T, polygon, project) {
    const shape = new T.Shape();
    function trace(ring, path) {
        ring.slice(0, -1).map(project).forEach(([x, z], index) => {
            if (index === 0) path.moveTo(x, -z);
            else path.lineTo(x, -z);
        });
        path.closePath();
    }
    trace(polygon[0], shape);
    for (const ring of polygon.slice(1)) {
        const hole = new T.Path();
        trace(ring, hole);
        shape.holes.push(hole);
    }
    return shape;
}

