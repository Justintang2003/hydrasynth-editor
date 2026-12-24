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
      440
    ],
    "openrect": [
      0,
      0,
      640,
      169
    ],
    "bglocked": 0,
    "openinpresentation": 1,
    "default_fontsize": 11.0,
    "default_fontface": 0,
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
    "devicewidth": 640.0,
    "description": "Full SysEx ASM Hydrasynth Editor (MaxBridge + CoreMIDI port of privatepublic-de/hydrasynth-editor)",
    "tags": "MIDI Hydrasynth SysEx Editor ASM",
    "boxes": [
      {
        "box": {
          "id": "obj-ui",
          "maxclass": "jsui",
          "filename": "hydra_editor_ui.js",
          "numinlets": 1,
          "numoutlets": 1,
          "outlettype": [
            ""
          ],
          "parameter_enable": 0,
          "patching_rect": [
            20,
            220,
            640,
            169
          ],
          "presentation": 1,
          "presentation_rect": [
            0,
            0,
            640,
            169
          ],
          "background": 1,
          "varname": "hydra_editor_ui"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "midiin",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            20,
            20,
            48,
            22
          ],
          "outlettype": [
            "int"
          ],
          "id": "obj-1"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "midiout",
          "numinlets": 1,
          "numoutlets": 0,
          "patching_rect": [
            20,
            56,
            56,
            22
          ],
          "outlettype": [],
          "id": "obj-2"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "node.script hydra_sysex_node.js @autostart 1 @watch 0",
          "numinlets": 1,
          "numoutlets": 2,
          "patching_rect": [
            140,
            96,
            300,
            22
          ],
          "outlettype": [
            "",
            ""
          ],
          "id": "obj-node"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "midiparse",
          "numinlets": 1,
          "numoutlets": 8,
          "patching_rect": [
            20,
            100,
            72,
            22
          ],
          "outlettype": [
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            ""
          ],
          "id": "obj-3"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend live_note",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            20,
            126,
            110,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-4"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend live_polyat",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            34,
            148,
            110,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-5"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend live_cc",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            48,
            170,
            110,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-6"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend live_at",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            76,
            214,
            110,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-7"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend live_bend",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            90,
            236,
            110,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-8"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "route url midi_in bridge_status strip_patch strip_mnames strip_vals strip_picked strip_confirm",
          "numinlets": 1,
          "numoutlets": 9,
          "patching_rect": [
            140,
            134,
            500,
            22
          ],
          "outlettype": [
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            "",
            ""
          ],
          "id": "obj-9"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_patch",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            520,
            134,
            120,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-10"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_mnames",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            520,
            162,
            126,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-11"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_picked",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            660,
            134,
            124,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-12"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_confirm",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            660,
            162,
            132,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-13"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "unpack 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0. 0.",
          "numinlets": 1,
          "numoutlets": 14,
          "patching_rect": [
            520,
            194,
            290,
            22
          ],
          "outlettype": [
            "float",
            "float",
            "float",
            "float",
            "float",
            "float",
            "float",
            "float",
            "float",
            "float",
            "float",
            "float",
            "float",
            "float"
          ],
          "id": "obj-14"
        }
      },
      {
        "box": {
          "id": "obj-inline_m1",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            700,
            20,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            174,
            44,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_m1",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "Macro 1",
              "parameter_shortname": "M1",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            700,
            46,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-15"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 0",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            20,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-16"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 0",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            20,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-17"
        }
      },
      {
        "box": {
          "id": "obj-inline_m2",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            790,
            20,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            234,
            44,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_m2",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "Macro 2",
              "parameter_shortname": "M2",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            790,
            46,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-18"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 1",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            44,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-19"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 1",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            44,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-20"
        }
      },
      {
        "box": {
          "id": "obj-inline_m3",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            880,
            20,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            294,
            44,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_m3",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "Macro 3",
              "parameter_shortname": "M3",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            880,
            46,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-21"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 2",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            68,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-22"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 2",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            68,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-23"
        }
      },
      {
        "box": {
          "id": "obj-inline_m4",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            970,
            20,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            354,
            44,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_m4",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "Macro 4",
              "parameter_shortname": "M4",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            970,
            46,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-24"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 3",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            92,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-25"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 3",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            92,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-26"
        }
      },
      {
        "box": {
          "id": "obj-inline_m5",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            1060,
            20,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            174,
            114,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_m5",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "Macro 5",
              "parameter_shortname": "M5",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            1060,
            46,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-27"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 4",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            116,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-28"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 4",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            116,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-29"
        }
      },
      {
        "box": {
          "id": "obj-inline_m6",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            1150,
            20,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            234,
            114,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_m6",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "Macro 6",
              "parameter_shortname": "M6",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            1150,
            46,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-30"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 5",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            140,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-31"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 5",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            140,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-32"
        }
      },
      {
        "box": {
          "id": "obj-inline_m7",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            1240,
            20,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            294,
            114,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_m7",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "Macro 7",
              "parameter_shortname": "M7",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            1240,
            46,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-33"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 6",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            164,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-34"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 6",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            164,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-35"
        }
      },
      {
        "box": {
          "id": "obj-inline_m8",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            700,
            90,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            354,
            114,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_m8",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "Macro 8",
              "parameter_shortname": "M8",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            700,
            116,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-36"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 7",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            188,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-37"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 7",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            188,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-38"
        }
      },
      {
        "box": {
          "id": "obj-inline_f1c",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            790,
            90,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            430,
            44,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_f1c",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "F1 Cutoff",
              "parameter_shortname": "F1 Cut",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.78
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            790,
            116,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-39"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 8",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            212,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-40"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 8",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            212,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-41"
        }
      },
      {
        "box": {
          "id": "obj-inline_f1r",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            880,
            90,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            498,
            44,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_f1r",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "F1 Res",
              "parameter_shortname": "F1 Res",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            880,
            116,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-42"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 9",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            236,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-43"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 9",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            236,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-44"
        }
      },
      {
        "box": {
          "id": "obj-inline_f1d",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            970,
            90,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            566,
            44,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_f1d",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "F1 Drive",
              "parameter_shortname": "F1 Drv",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            970,
            116,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-45"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 10",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            260,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-46"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 10",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            260,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-47"
        }
      },
      {
        "box": {
          "id": "obj-inline_f2c",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            1060,
            90,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            430,
            114,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_f2c",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "F2 Cutoff",
              "parameter_shortname": "F2 Cut",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.78
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            1060,
            116,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-48"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 11",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            284,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-49"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 11",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            284,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-50"
        }
      },
      {
        "box": {
          "id": "obj-inline_f2r",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            1150,
            90,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            498,
            114,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_f2r",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "F2 Res",
              "parameter_shortname": "F2 Res",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                0.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            1150,
            116,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-51"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 12",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            308,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-52"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 12",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            308,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-53"
        }
      },
      {
        "box": {
          "id": "obj-inline_f2m",
          "maxclass": "live.slider",
          "numinlets": 1,
          "numoutlets": 2,
          "outlettype": [
            "",
            "float"
          ],
          "parameter_enable": 1,
          "patching_rect": [
            1240,
            90,
            40,
            22
          ],
          "presentation": 1,
          "presentation_rect": [
            566,
            114,
            44,
            48
          ],
          "background": 0,
          "varname": "inline_f2m",
          "orientation": 0,
          "relative": 1,
          "showname": 0,
          "shownumber": 0,
          "slidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeslidercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "knobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "activeknobcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tribordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "tricolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "trioncolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "modulationcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "textcolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "focusbordercolor": [
            0.0,
            0.0,
            0.0,
            0.0
          ],
          "saved_attribute_attributes": {
            "valueof": {
              "parameter_longname": "F2 Morph",
              "parameter_shortname": "F2 Mrp",
              "parameter_type": 0,
              "parameter_unitstyle": 1,
              "parameter_mappable": 1,
              "parameter_initial": [
                1.0
              ],
              "parameter_initial_enable": 1,
              "parameter_range": [
                0.0,
                1.0
              ]
            }
          },
          "appearance": 0
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            1240,
            116,
            66,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-54"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend set_norm 13",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            860,
            332,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-55"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_set 13",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            990,
            332,
            120,
            20
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-56"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "send hydra_ed_to_jweb",
          "numinlets": 1,
          "numoutlets": 0,
          "patching_rect": [
            140,
            174,
            140,
            22
          ],
          "outlettype": [],
          "id": "obj-57"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend url",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            20,
            134,
            82,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-58"
        }
      },
      {
        "box": {
          "maxclass": "message",
          "text": "url_ready",
          "numinlets": 2,
          "numoutlets": 1,
          "outlettype": [
            ""
          ],
          "patching_rect": [
            20,
            174,
            68,
            22
          ],
          "id": "obj-59"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend midi_in",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            300,
            174,
            102,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-60"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend bridge_status",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            420,
            174,
            130,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-61"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "live.path live_set",
          "numinlets": 1,
          "numoutlets": 3,
          "patching_rect": [
            700,
            250,
            130,
            22
          ],
          "outlettype": [
            "",
            "",
            ""
          ],
          "id": "obj-62"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "t b l",
          "numinlets": 1,
          "numoutlets": 2,
          "patching_rect": [
            840,
            250,
            54,
            22
          ],
          "outlettype": [
            "",
            ""
          ],
          "id": "obj-63"
        }
      },
      {
        "box": {
          "maxclass": "message",
          "text": "property tempo",
          "numinlets": 2,
          "numoutlets": 1,
          "outlettype": [
            ""
          ],
          "patching_rect": [
            840,
            278,
            100,
            22
          ],
          "id": "obj-64"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "live.observer",
          "numinlets": 2,
          "numoutlets": 2,
          "patching_rect": [
            700,
            306,
            120,
            22
          ],
          "outlettype": [
            "",
            ""
          ],
          "id": "obj-65"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend live_tempo",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            700,
            338,
            132,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-66"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "receive hydra_ed_from_jweb",
          "numinlets": 0,
          "numoutlets": 1,
          "patching_rect": [
            480,
            20,
            165,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-67"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "route midi_send bridge_status_req",
          "numinlets": 1,
          "numoutlets": 3,
          "patching_rect": [
            480,
            56,
            205,
            22
          ],
          "outlettype": [
            "",
            "",
            ""
          ],
          "id": "obj-68"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend midi_send",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            480,
            96,
            114,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-69"
        }
      },
      {
        "box": {
          "maxclass": "message",
          "text": "bridge_status_req",
          "numinlets": 2,
          "numoutlets": 1,
          "outlettype": [
            ""
          ],
          "patching_rect": [
            610,
            96,
            114,
            22
          ],
          "id": "obj-70"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "route open restart_bridge strip_step strip_menu strip_goto script",
          "numinlets": 1,
          "numoutlets": 7,
          "patching_rect": [
            410,
            250,
            330,
            22
          ],
          "outlettype": [
            "",
            "",
            "",
            "",
            "",
            "",
            ""
          ],
          "id": "obj-71"
        }
      },
      {
        "box": {
          "maxclass": "message",
          "text": "open",
          "numinlets": 2,
          "numoutlets": 1,
          "outlettype": [
            ""
          ],
          "patching_rect": [
            410,
            286,
            44,
            22
          ],
          "id": "obj-72"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "pcontrol",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            410,
            320,
            58,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-73"
        }
      },
      {
        "box": {
          "maxclass": "message",
          "text": "restart_bridge",
          "numinlets": 2,
          "numoutlets": 1,
          "outlettype": [
            ""
          ],
          "patching_rect": [
            470,
            286,
            96,
            22
          ],
          "id": "obj-74"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_step",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            576,
            286,
            108,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-75"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_menu",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            576,
            314,
            118,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-76"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend strip_goto",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            576,
            342,
            120,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-77"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "prepend script",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            576,
            370,
            92,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-78"
        }
      },
      {
        "box": {
          "maxclass": "newobj",
          "text": "thispatcher",
          "numinlets": 1,
          "numoutlets": 1,
          "patching_rect": [
            688,
            370,
            84,
            22
          ],
          "outlettype": [
            ""
          ],
          "id": "obj-79"
        }
      },
      {
        "box": {
          "id": "obj-editor-win",
          "maxclass": "newobj",
          "text": "p Hydrasynth_SysEx_Editor",
          "numinlets": 1,
          "numoutlets": 0,
          "patching_rect": [
            410,
            354,
            165,
            22
          ],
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
              80,
              60,
              1560,
              1040
            ],
            "openrect": [
              0,
              0,
              1480,
              980
            ],
            "bglocked": 0,
            "openinpresentation": 1,
            "default_fontsize": 11.0,
            "default_fontname": "Ableton Sans Medium Regular",
            "toolbarvisible": 0,
            "enablehscroll": 0,
            "enablevscroll": 0,
            "title": "Hydrasynth SysEx Editor",
            "bgcolor": [
              0.067,
              0.067,
              0.075,
              1.0
            ],
            "boxes": [
              {
                "box": {
                  "id": "ed-in",
                  "maxclass": "inlet",
                  "numinlets": 0,
                  "numoutlets": 1,
                  "outlettype": [
                    ""
                  ],
                  "patching_rect": [
                    20,
                    14,
                    24,
                    24
                  ]
                }
              },
              {
                "box": {
                  "id": "ed-recv",
                  "maxclass": "newobj",
                  "text": "receive hydra_ed_to_jweb",
                  "numinlets": 0,
                  "numoutlets": 1,
                  "outlettype": [
                    ""
                  ],
                  "patching_rect": [
                    60,
                    14,
                    150,
                    22
                  ]
                }
              },
              {
                "box": {
                  "id": "ed-rt",
                  "maxclass": "newobj",
                  "text": "route url midi_in bridge_status",
                  "numinlets": 1,
                  "numoutlets": 4,
                  "outlettype": [
                    "",
                    "",
                    "",
                    ""
                  ],
                  "patching_rect": [
                    60,
                    44,
                    180,
                    22
                  ]
                }
              },
              {
                "box": {
                  "id": "ed-prep-read",
                  "maxclass": "newobj",
                  "text": "prepend read",
                  "numinlets": 1,
                  "numoutlets": 1,
                  "outlettype": [
                    ""
                  ],
                  "patching_rect": [
                    60,
                    74,
                    86,
                    22
                  ]
                }
              },
              {
                "box": {
                  "id": "ed-prep-mi",
                  "maxclass": "newobj",
                  "text": "prepend midi_in",
                  "numinlets": 1,
                  "numoutlets": 1,
                  "outlettype": [
                    ""
                  ],
                  "patching_rect": [
                    160,
                    74,
                    102,
                    22
                  ]
                }
              },
              {
                "box": {
                  "id": "ed-prep-bs",
                  "maxclass": "newobj",
                  "text": "prepend bridge_status",
                  "numinlets": 1,
                  "numoutlets": 1,
                  "outlettype": [
                    ""
                  ],
                  "patching_rect": [
                    274,
                    74,
                    132,
                    22
                  ]
                }
              },
              {
                "box": {
                  "id": "ed-jweb",
                  "varname": "ed-jweb",
                  "maxclass": "jweb",
                  "numinlets": 1,
                  "numoutlets": 1,
                  "outlettype": [
                    ""
                  ],
                  "patching_rect": [
                    20,
                    110,
                    1480,
                    980
                  ],
                  "presentation": 1,
                  "presentation_rect": [
                    0,
                    0,
                    1480,
                    980
                  ],
                  "rendermode": 0,
                  "url": ""
                }
              },
              {
                "box": {
                  "id": "ed-send",
                  "maxclass": "newobj",
                  "text": "send hydra_ed_from_jweb",
                  "numinlets": 1,
                  "numoutlets": 0,
                  "patching_rect": [
                    20,
                    880,
                    160,
                    22
                  ]
                }
              },
              {
                "box": {
                  "id": "ed-fit",
                  "maxclass": "newobj",
                  "text": "js hydra_window_fit.js",
                  "numinlets": 1,
                  "numoutlets": 1,
                  "outlettype": [
                    ""
                  ],
                  "patching_rect": [
                    420,
                    14,
                    150,
                    22
                  ]
                }
              }
            ],
            "lines": [
              {
                "patchline": {
                  "source": [
                    "ed-recv",
                    0
                  ],
                  "destination": [
                    "ed-rt",
                    0
                  ]
                }
              },
              {
                "patchline": {
                  "source": [
                    "ed-rt",
                    0
                  ],
                  "destination": [
                    "ed-prep-read",
                    0
                  ]
                }
              },
              {
                "patchline": {
                  "source": [
                    "ed-prep-read",
                    0
                  ],
                  "destination": [
                    "ed-jweb",
                    0
                  ]
                }
              },
              {
                "patchline": {
                  "source": [
                    "ed-rt",
                    1
                  ],
                  "destination": [
                    "ed-prep-mi",
                    0
                  ]
                }
              },
              {
                "patchline": {
                  "source": [
                    "ed-prep-mi",
                    0
                  ],
                  "destination": [
                    "ed-jweb",
                    0
                  ]
                }
              },
              {
                "patchline": {
                  "source": [
                    "ed-rt",
                    2
                  ],
                  "destination": [
                    "ed-prep-bs",
                    0
                  ]
                }
              },
              {
                "patchline": {
                  "source": [
                    "ed-prep-bs",
                    0
                  ],
                  "destination": [
                    "ed-jweb",
                    0
                  ]
                }
              },
              {
                "patchline": {
                  "source": [
                    "ed-jweb",
                    0
                  ],
                  "destination": [
                    "ed-send",
                    0
                  ]
                }
              }
            ]
          }
        }
      }
    ],
    "lines": [
      {
        "patchline": {
          "source": [
            "obj-1",
            0
          ],
          "destination": [
            "obj-2",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-1",
            0
          ],
          "destination": [
            "obj-3",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-3",
            0
          ],
          "destination": [
            "obj-4",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-4",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-3",
            1
          ],
          "destination": [
            "obj-5",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-5",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-3",
            2
          ],
          "destination": [
            "obj-6",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-6",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-3",
            4
          ],
          "destination": [
            "obj-7",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-7",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-3",
            5
          ],
          "destination": [
            "obj-8",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-8",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-node",
            0
          ],
          "destination": [
            "obj-9",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-9",
            3
          ],
          "destination": [
            "obj-10",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-10",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-9",
            4
          ],
          "destination": [
            "obj-11",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-11",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-9",
            6
          ],
          "destination": [
            "obj-12",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-12",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-9",
            7
          ],
          "destination": [
            "obj-13",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-13",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-9",
            5
          ],
          "destination": [
            "obj-14",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            0
          ],
          "destination": [
            "obj-15",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-15",
            0
          ],
          "destination": [
            "obj-inline_m1",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            0
          ],
          "destination": [
            "obj-16",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-16",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m1",
            0
          ],
          "destination": [
            "obj-17",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-17",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m1",
            0
          ],
          "destination": [
            "obj-16",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            1
          ],
          "destination": [
            "obj-18",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-18",
            0
          ],
          "destination": [
            "obj-inline_m2",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            1
          ],
          "destination": [
            "obj-19",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-19",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m2",
            0
          ],
          "destination": [
            "obj-20",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-20",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m2",
            0
          ],
          "destination": [
            "obj-19",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            2
          ],
          "destination": [
            "obj-21",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-21",
            0
          ],
          "destination": [
            "obj-inline_m3",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            2
          ],
          "destination": [
            "obj-22",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-22",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m3",
            0
          ],
          "destination": [
            "obj-23",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-23",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m3",
            0
          ],
          "destination": [
            "obj-22",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            3
          ],
          "destination": [
            "obj-24",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-24",
            0
          ],
          "destination": [
            "obj-inline_m4",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            3
          ],
          "destination": [
            "obj-25",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-25",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m4",
            0
          ],
          "destination": [
            "obj-26",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-26",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m4",
            0
          ],
          "destination": [
            "obj-25",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            4
          ],
          "destination": [
            "obj-27",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-27",
            0
          ],
          "destination": [
            "obj-inline_m5",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            4
          ],
          "destination": [
            "obj-28",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-28",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m5",
            0
          ],
          "destination": [
            "obj-29",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-29",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m5",
            0
          ],
          "destination": [
            "obj-28",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            5
          ],
          "destination": [
            "obj-30",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-30",
            0
          ],
          "destination": [
            "obj-inline_m6",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            5
          ],
          "destination": [
            "obj-31",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-31",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m6",
            0
          ],
          "destination": [
            "obj-32",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-32",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m6",
            0
          ],
          "destination": [
            "obj-31",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            6
          ],
          "destination": [
            "obj-33",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-33",
            0
          ],
          "destination": [
            "obj-inline_m7",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            6
          ],
          "destination": [
            "obj-34",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-34",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m7",
            0
          ],
          "destination": [
            "obj-35",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-35",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m7",
            0
          ],
          "destination": [
            "obj-34",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            7
          ],
          "destination": [
            "obj-36",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-36",
            0
          ],
          "destination": [
            "obj-inline_m8",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            7
          ],
          "destination": [
            "obj-37",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-37",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m8",
            0
          ],
          "destination": [
            "obj-38",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-38",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_m8",
            0
          ],
          "destination": [
            "obj-37",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            8
          ],
          "destination": [
            "obj-39",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-39",
            0
          ],
          "destination": [
            "obj-inline_f1c",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            8
          ],
          "destination": [
            "obj-40",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-40",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f1c",
            0
          ],
          "destination": [
            "obj-41",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-41",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f1c",
            0
          ],
          "destination": [
            "obj-40",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            9
          ],
          "destination": [
            "obj-42",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-42",
            0
          ],
          "destination": [
            "obj-inline_f1r",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            9
          ],
          "destination": [
            "obj-43",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-43",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f1r",
            0
          ],
          "destination": [
            "obj-44",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-44",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f1r",
            0
          ],
          "destination": [
            "obj-43",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            10
          ],
          "destination": [
            "obj-45",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-45",
            0
          ],
          "destination": [
            "obj-inline_f1d",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            10
          ],
          "destination": [
            "obj-46",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-46",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f1d",
            0
          ],
          "destination": [
            "obj-47",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-47",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f1d",
            0
          ],
          "destination": [
            "obj-46",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            11
          ],
          "destination": [
            "obj-48",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-48",
            0
          ],
          "destination": [
            "obj-inline_f2c",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            11
          ],
          "destination": [
            "obj-49",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-49",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f2c",
            0
          ],
          "destination": [
            "obj-50",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-50",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f2c",
            0
          ],
          "destination": [
            "obj-49",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            12
          ],
          "destination": [
            "obj-51",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-51",
            0
          ],
          "destination": [
            "obj-inline_f2r",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            12
          ],
          "destination": [
            "obj-52",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-52",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f2r",
            0
          ],
          "destination": [
            "obj-53",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-53",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f2r",
            0
          ],
          "destination": [
            "obj-52",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            13
          ],
          "destination": [
            "obj-54",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-54",
            0
          ],
          "destination": [
            "obj-inline_f2m",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-14",
            13
          ],
          "destination": [
            "obj-55",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-55",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f2m",
            0
          ],
          "destination": [
            "obj-56",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-56",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-inline_f2m",
            0
          ],
          "destination": [
            "obj-55",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-9",
            0
          ],
          "destination": [
            "obj-58",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-58",
            0
          ],
          "destination": [
            "obj-57",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-9",
            0
          ],
          "destination": [
            "obj-59",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-59",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-9",
            1
          ],
          "destination": [
            "obj-60",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-60",
            0
          ],
          "destination": [
            "obj-57",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-9",
            2
          ],
          "destination": [
            "obj-61",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-61",
            0
          ],
          "destination": [
            "obj-57",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-61",
            0
          ],
          "destination": [
            "obj-ui",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-62",
            0
          ],
          "destination": [
            "obj-63",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-63",
            0
          ],
          "destination": [
            "obj-64",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-64",
            0
          ],
          "destination": [
            "obj-65",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-63",
            1
          ],
          "destination": [
            "obj-65",
            1
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-65",
            0
          ],
          "destination": [
            "obj-66",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-66",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-67",
            0
          ],
          "destination": [
            "obj-68",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-68",
            0
          ],
          "destination": [
            "obj-69",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-69",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-68",
            1
          ],
          "destination": [
            "obj-70",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-70",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-ui",
            0
          ],
          "destination": [
            "obj-71",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-71",
            0
          ],
          "destination": [
            "obj-72",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-72",
            0
          ],
          "destination": [
            "obj-73",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-71",
            1
          ],
          "destination": [
            "obj-74",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-74",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-71",
            2
          ],
          "destination": [
            "obj-75",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-75",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-71",
            3
          ],
          "destination": [
            "obj-76",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-76",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-71",
            4
          ],
          "destination": [
            "obj-77",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-77",
            0
          ],
          "destination": [
            "obj-node",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-71",
            5
          ],
          "destination": [
            "obj-78",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-78",
            0
          ],
          "destination": [
            "obj-79",
            0
          ]
        }
      },
      {
        "patchline": {
          "source": [
            "obj-73",
            0
          ],
          "destination": [
            "obj-editor-win",
            0
          ]
        }
      }
    ],
    "dependency_cache": [
      {
        "name": "hydra_editor_ui.js",
        "bootpath": ".",
        "type": "TEXT",
        "implicit": 1
      },
      {
        "name": "hydra_sysex_node.js",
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