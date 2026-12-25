import dynamic from "next/dynamic";

export const ParallelPanel = dynamic(() => import("./parallel-incident"), { ssr: false });
