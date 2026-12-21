{
  "patcher": {
    "fileversion": 1,
    "appversion": {
      "major": 8,
      "minor": 6,
      "revision": 2,
      "architecture": "x64",
      "modernui": 1
    },
    "classnamespace": "box",
    "rect": [
      100,
      100,
      820,
      340
    ],
    "openrect": [
      0,
      0,
      640,
      300
    ],
    "bglocked": 0,
    "openinpresentation": 0,
    "default_fontsize": 11.0,
    "default_fontname": "Ableton Sans Medium Regular",
    "gridonopen": 1,
    "gridsize": [
      10.0,
      10.0
    ],
    "gridsnaponopen": 1,
    "objectsnaponopen": 1,
    "statusbarvisible": 2,
    "toolbarvisible": 0,
    "enablehscroll": 0,
    "enablevscroll": 0,
    "devicewidth": 420.0,
    "description": "Hydrasynth Editor companion: streams the track's audio waveform to the editor's oscilloscope",
    "tags": "Audio Scope Oscilloscope Hydrasynth",
    "boxes": [
      {
        "box": {
          "id": "o-plugin",
          "maxclass": "newobj",
          "text": "plugin~",
          "numinlets": 0,
          "numoutlets": 2,
          "patching_rect": [
            20,
            20,
            70,
            22
          ],
          "outlettype": [
            "signal",
            "signal"
          ]
        }
      },
      {
        "box": {
          "id": "o-plugout",
          "maxclass": "newobj",
          "text": "plugout~",
          "numinlets": 2,
          "numoutlets": 0,
          "patching_rect": [
            130,
            20,
            70,
            22
          ],
          "outlettype": []
        }
      },
      {
        "box": {
          "id": "o-sum",
          "maxclass": "newobj",
          "text": "+~",
          "numinlets": 2,
          "numoutlets": 1,
          "patching_rect": [
            80,
            70,
            40,
            22
          ],
          "outlettype": [
            "signal"
          ]
        }
      },
      {
        "box": {
          "id": "o-buf",
          "maxclass": "newobj",
          "text": "buffer~ hydra_scope_buf @samps 1024",
          "numinlets": 2,
          "numoutlets": 2,
          "patching_rect": [
            20,
            120,
            230,
            22
          ],
          "outlettype": [
            "",
            ""
          ]
        }
      },
      {
        "box": {
          "id": "o-rec",
          "maxclass": "newobj",
          "text": "record~ hydra_scope_buf",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            20,
            160,
            190,
            22
          ],
          "outlettype": [
            ""
          ]
        }
      },
      {
        "box": {
          "id": "o-lb",
          "maxclass": "newobj",
          "text": "loadbang",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            20,
            200,
            68,
            22
          ],
          "outlettype": [
            ""
          ]
        }
      },
      {
        "box": {
          "id": "o-metro",
          "maxclass": "newobj",
          "text": "metro 36",
          "numinlets": 2,
          "numoutlets": 1,
          "patching_rect": [
            20,
            240,
            76,
            22
          ],
          "outlettype": [
            ""
          ]
        }
      },
      {
        "box": {
          "id": "o-one",
          "maxclass": "message",
          "text": "1",
          "numinlets": 2,
          "numoutlets": 1,
          "outlettype": [
            ""
          ],
          "patching_rect": [
            120,
            240,
            32,
            22
          ]
        }
      },
      {
        "box": {
          "id": "o-delay",
          "maxclass": "newobj",
          "text": "delay 33",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            20,
            280,
            76,
            22
          ],
          "outlettype": [
            ""
          ]
        }
      },
      {
        "box": {
          "id": "o-js",
          "maxclass": "newobj",
          "text": "js hydra_scope_capture.js",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            120,
            280,
            160,
            22
          ],
          "outlettype": [
            ""
          ]
        }
      },
      {
        "box": {
          "id": "o-node",
          "maxclass": "newobj",
          "text": "node.script hydra_scope_node.js @autostart 1",
          "numinlets": 1,
          "numoutlets": 2,
          "patching_rect": [
            310,
            280,
            290,
            22
          ],
          "outlettype": [
            "",
            ""
          ]
        }
      }
    ],
    "lines": [
      {
        "patchline": {
          "source": [
            "o-plugin",
            0
          ],
          "destination": [
            "o-plugout",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-plugin",
            1
          ],
          "destination": [
            "o-plugout",
            1
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-plugin",
            0
          ],
          "destination": [
            "o-sum",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-plugin",
            1
          ],
          "destination": [
            "o-sum",
            1
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-sum",
            0
          ],
          "destination": [
            "o-rec",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-lb",
            0
          ],
          "destination": [
            "o-metro",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-metro",
            0
          ],
          "destination": [
            "o-one",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-one",
            0
          ],
          "destination": [
            "o-rec",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-metro",
            0
          ],
          "destination": [
            "o-delay",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-delay",
            0
          ],
          "destination": [
            "o-js",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "o-js",
            0
          ],
          "destination": [
            "o-node",
            0
          ]
        }
      }
    ],
    "dependency_cache": [
      {
        "name": "hydra_scope_capture.js",
        "bootpath": ".",
        "type": "TEXT",
        "implicit": 1
      },
      {
        "name": "hydra_scope_node.js",
        "bootpath": ".",
        "type": "TEXT",
        "implicit": 1
      }
    ],
    "autosave": 0,
    "bgcolor": [
      0.067,
      0.067,
      0.075,
      1.0
    ]
  }
}