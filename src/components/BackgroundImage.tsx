import React from "react";

interface BackgroundImageProps {
  videoId?: string | null;
  hidden?: boolean;
}

/** `hidden`: something opaque covers the whole page (the playing video), so
 *  the blurred full-screen layer is not kept around for nothing. */
const BackgroundImage = ({ videoId, hidden = false }: BackgroundImageProps) => {
  if (!videoId || hidden) return null;
  const url = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  return (
    <div className="fixed z-[-1] top-[-5%] left-[-5%] w-[110%] h-[110%] bg-cover [filter:blur(15px)]" style={{ backgroundImage: `url(${url})` }}/>
  );
};

export default BackgroundImage;
