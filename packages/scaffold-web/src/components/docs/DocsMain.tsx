import { useCollections } from "../../hooks/useCollections";
import { useDocTree } from "../../hooks/useDocTree";
import type { Route } from "../../route";
import { AssetPage } from "./AssetPage";
import { CollectionHome } from "./CollectionHome";
import { DocsHome } from "./DocsHome";
import { DocView } from "./DocView";

interface Props {
  route: Route;
  navigate: (patch: Partial<Route>) => void;
  replaceRoute: (patch: Partial<Route>) => void;
  tick: number;
  onError: (message: string) => void;
  onAuthRequired: () => void;
}

/** Docs' main area: an asset, a doc, a collection's page, or every collection, with a header naming where you are. */
export function DocsMain({ route, navigate, replaceRoute, tick, onError, onAuthRequired }: Props) {
  const collections = useCollections(tick, onError, onAuthRequired);
  const tree = useDocTree(route.doc || route.asset ? undefined : route.collection, tick, onError, onAuthRequired);
  const collection = collections?.find((c) => c.key === route.collection?.toLowerCase());

  return (
    <>
      <header className="topbar">
        <div className="crumbs">
          {collection && (route.doc || route.asset) ? (
            <button className="link" onClick={() => navigate({ view: "docs", collection: collection.key, doc: undefined, section: undefined, asset: undefined })}>
              {collection.name}
            </button>
          ) : (
            <h1>{collection?.name ?? (route.asset ? "File" : "Docs")}</h1>
          )}
        </div>
      </header>
      <div className="doc-scroll">
        {route.asset ? (
          <AssetPage id={route.asset} tick={tick} onAuthRequired={onAuthRequired} />
        ) : route.doc ? (
          <DocView route={route} replaceRoute={replaceRoute} tick={tick} onAuthRequired={onAuthRequired} />
        ) : route.collection ? (
          <CollectionHome tree={tree} navigate={navigate} />
        ) : (
          <DocsHome collections={collections} navigate={navigate} />
        )}
      </div>
    </>
  );
}
