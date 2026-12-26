"""Split the Home preset so one slow indexer cannot hold up the others."""

INDEXERS = (
    ("rutor", "RuTor"),
    ("aniliberty", "AniLiberty"),
    ("nnm", "NoNaMe Club"),
    ("bigfan", "BigFANGroup"),
    ("newstudio", "NewStudio"),
)


def configure_search(config):
    presets = config["presets"]
    knaben = next(p for p in presets if p["instanceId"] == "home-knaben")
    knaben["options"]["timeout"] = 8000
    for pos, preset in enumerate(presets):
        if preset["instanceId"] != "home-prowlarr":
            continue
        presets[pos:pos + 1] = [
            {
                **preset,
                "instanceId": f"home-prowlarr-{suffix}",
                "options": {
                    **preset["options"],
                    "name": f"Prowlarr - {name}",
                    "indexers": [name],
                    "timeout": 12000,
                },
            }
            for suffix, name in INDEXERS
        ]
        config["dynamicAddonFetching"] = {
            "enabled": True,
            "condition": "count(seeders(language(totalStreams, 'Russian'), 3)) >= 5",
        }
        break
