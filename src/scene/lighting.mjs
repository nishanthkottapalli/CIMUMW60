/** Balanced daylight without mandatory expensive postprocessing on phones. */
export function configureLighting(T,scene,renderer){
    renderer.outputColorSpace=T.SRGBColorSpace;
    renderer.toneMapping=T.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.2;
    scene.background=new T.Color("#c2d1d8");
    scene.add(new T.HemisphereLight(0xf6fbff,0x8b9282,1.6));
    const sun=new T.DirectionalLight(0xfff2df,2.0);
    sun.position.set(-600,1000,450);scene.add(sun,sun.target);
    return sun;
}
