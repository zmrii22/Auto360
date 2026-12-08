(* =====================================================================
   AutoLine 360 - DUT_AlarmCode
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/contracts/src/alarms.ts (ALM-001 ... ALM-014)
   ===================================================================== *)

(* Not 'strict': FB_AlarmManager maps array index 1..14 to the code. *)
{attribute 'qualified_only'}
TYPE E_AlarmCode :
(
    ALM_NONE                := 0,
    ALM_001_ESTOP           := 1,   (* CRITICAL trip latch  *)
    ALM_002_GUARD           := 2,   (* CRITICAL trip latch  *)
    ALM_003_DRIVE_FAULT     := 3,   (* CRITICAL trip latch  *)
    ALM_004_LOW_AIR         := 4,   (* HIGH     trip latch  *)
    ALM_005_JAM             := 5,   (* HIGH     trip latch, invalidates tracking *)
    ALM_006_ENTRY_BLOCKED   := 6,   (* HIGH     trip latch, invalidates tracking *)
    ALM_007_DIVERTER_FB     := 7,   (* HIGH     trip latch, invalidates tracking *)
    ALM_008_LANE_FULL       := 8,   (* MEDIUM   no trip, non-latching *)
    ALM_009_LINK_STALE      := 9,   (* CRITICAL trip latch  *)
    ALM_010_AMBIGUOUS       := 10,  (* WARNING  no trip, non-latching *)
    ALM_011_MISSED_EXIT     := 11,  (* HIGH     trip latch, invalidates tracking *)
    ALM_012_INVALID_SETTING := 12,  (* WARNING  no trip, non-latching *)
    ALM_013_PRECHECK_FAILED := 13,  (* HIGH     trip latch  *)
    ALM_014_UNTRACKED_EXIT  := 14   (* WARNING  no trip, non-latching *)
) USINT;
END_TYPE

(* Not 'strict': severities are compared by rank (lower = worse). *)
{attribute 'qualified_only'}
TYPE E_AlarmSeverity :
(
    SEV_CRITICAL := 1,
    SEV_HIGH     := 2,
    SEV_MEDIUM   := 3,
    SEV_WARNING  := 4
) USINT;
END_TYPE

TYPE ST_AlarmDef :
STRUCT
    eSeverity            : E_AlarmSeverity;
    xTripsMachine        : BOOL;
    xLatching            : BOOL;
    xInvalidatesTracking : BOOL;
END_STRUCT
END_TYPE

(* ISA-18.2 style instance: present = listed on the HMI. *)
TYPE ST_AlarmInstance :
STRUCT
    xPresent      : BOOL;   (* listed *)
    xActive       : BOOL;   (* condition currently TRUE *)
    xAcknowledged : BOOL;
    udiRaisedMs   : UDINT;  (* controller time at raise *)
    uiOccurrences : UINT;
END_STRUCT
END_TYPE
