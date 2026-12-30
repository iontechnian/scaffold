import type { CollectionDTO, DocTreeDTO } from "../../api";
import type { Route } from "../../route";
import { Icon } from "../../util";
import { AssetPage } from "./AssetPage";
import type { DocActions } from "./doc-actions";
import { CollectionHome } from "./CollectionHome";
import { DocsHome } from "./DocsHome";
import { DocView } from "./DocView";

interface Props {
  /** Docs' collections and the open collection's page tree, loaded by the workspace (null while loading). */
  collections: CollectionDTO[] | null;
  tree: DocTreeDTO | null;
  route: Route;
  navigate: (patch: Partial<Route>) => void;
  replaceRoute: (patch: Partial<Route>) => void;
  tick: number;
  onAuthRequired: () => void;
  /** Opens the new collection dialog (a collection in no space; spaces offer their own). */
  onNewCollection: () => void;
  /** Reloads the workspace after a change made here (an archived collection restored). */
  onChanged: () => void;
  onError: (message: string) => void;
  /** Archive, restore and delete the open doc (DOCS-14). */
  docActions?: DocActions;
}

/** Docs' main area: an asset, a doc, a collection's page, or every collection, with a header naming where you are. */
export function DocsMain({ collections, tree, route, navigate, replaceRoute, tick, onAuthRequired, onNewCollection, onChanged, onError, docActions }: Props) {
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
            <h1>{collection?.name ?? (route.asset ? "File" : "All docs")}</h1>
          )}
        </div>
        {!route.collection && !route.doc && !route.asset && (
          <div className="toolbar">
            <button className="btn" onClick={onNewCollection}>
              <Icon name="plus" size={14} /> New collection
            </button>
          </div>
        )}
      </header>
      <div className="doc-scroll">
        {route.asset ? (
          <AssetPage id={route.asset} tick={tick} onAuthRequired={onAuthRequired} />
        ) : route.doc ? (
          <DocView route={route} replaceRoute={replaceRoute} tick={tick} onAuthRequired={onAuthRequired} actions={docActions} />
        ) : route.collection ? (
          <CollectionHome tree={tree} navigate={navigate} />
        ) : (
          <DocsHome collections={collections} navigate={navigate} tick={tick} onChanged={onChanged} onError={onError} onAuthRequired={onAuthRequired} />
        )}
      </div>
    </>
  );
}
