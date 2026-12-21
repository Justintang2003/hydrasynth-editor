"""Reusable 100% invisible Live Automation / MIDI-Map overlay builders for M4L wrappers."""

TRANSPARENT = [0.0, 0.0, 0.0, 0.0]


def make_transparent_dial(varname, longname, shortname, cx, cy, r, default_val=0.5, unit_style=1, ptype=0, rng=None):
    """Invisible full-area vertical live.slider (relative=1) covering 100% of any knob size for Automation & MIDI Map."""
    pad = 2
    size = (r + pad) * 2
    valueof = {
        "parameter_longname": longname,
        "parameter_shortname": shortname,
        "parameter_type": ptype,
        "parameter_unitstyle": unit_style,
        "parameter_mappable": 1,
        "parameter_initial": [default_val],
        "parameter_initial_enable": 1,
        "parameter_range": rng if rng is not None else [0.0, 1.0],
    }
    return {
        "box": {
            "id": f"obj-{varname}",
            "maxclass": "live.slider",
            "numinlets": 1,
            "numoutlets": 2,
            "outlettype": ["", "float"],
            "parameter_enable": 1,
            "patching_rect": [520.0, 20.0, 28.0, 48.0],
            "presentation": 1,
            "presentation_rect": [cx - r - pad, cy - r - pad, size, size],
            "background": 0,
            "varname": varname,
            "orientation": 0,
            "relative": 1,
            "showname": 0,
            "shownumber": 0,
            "slidercolor": TRANSPARENT,
            "activeslidercolor": TRANSPARENT,
            "knobcolor": TRANSPARENT,
            "activeknobcolor": TRANSPARENT,
            "tribordercolor": TRANSPARENT,
            "tricolor": TRANSPARENT,
            "trioncolor": TRANSPARENT,
            "modulationcolor": TRANSPARENT,
            "textcolor": TRANSPARENT,
            "focusbordercolor": TRANSPARENT,
            "saved_attribute_attributes": {"valueof": valueof},
        }
    }


def make_transparent_toggle(varname, longname, shortname, x, y, w, h, default_val=0.0):
    """Invisible live.text (mode=1) toggle covering a jsui button for native Automation & MIDI Map."""
    return {
        "box": {
            "id": f"obj-{varname}",
            "maxclass": "live.text",
            "numinlets": 1,
            "numoutlets": 2,
            "outlettype": ["", ""],
            "parameter_enable": 1,
            "patching_rect": [520.0, 120.0, 44.0, 18.0],
            "presentation": 1,
            "presentation_rect": [x, y, w, h],
            "background": 0,
            "varname": varname,
            "mode": 1,
            "text": "",
            "texton": "",
            "bgcolor": TRANSPARENT,
            "activebgcolor": TRANSPARENT,
            "bgoncolor": TRANSPARENT,
            "activebgoncolor": TRANSPARENT,
            "bordercolor": TRANSPARENT,
            "focusbordercolor": TRANSPARENT,
            "textcolor": TRANSPARENT,
            "activetextcolor": TRANSPARENT,
            "textoncolor": TRANSPARENT,
            "activetextoncolor": TRANSPARENT,
            "saved_attribute_attributes": {
                "valueof": {
                    "parameter_longname": longname,
                    "parameter_shortname": shortname,
                    "parameter_type": 2,
                    "parameter_enum": ["Off", "On"],
                    "parameter_mappable": 1,
                    "parameter_initial": [default_val],
                    "parameter_initial_enable": 1,
                }
            },
        }
    }
