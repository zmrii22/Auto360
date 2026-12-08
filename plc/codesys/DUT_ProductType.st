(* =====================================================================
   AutoLine 360 - DUT_ProductType
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/contracts (ProductClass, Destination, TrackSlot)
   The controller never sees product identity: only photoeye edges,
   class bits and encoder pulses. Slots are the controller's own belief.
   ===================================================================== *)

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_ProductClass :
(
    CLS_PENDING   := 0,   (* registered at entry, not yet classified *)
    CLS_A         := 1,
    CLS_B         := 2,
    CLS_UNKNOWN   := 3,   (* no class bit, or passed classifier window *)
    CLS_AMBIGUOUS := 4    (* both class bits TRUE: always rejected *)
) USINT;
END_TYPE

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_Destination :
(
    DEST_NONE   := 0,
    DEST_A      := 1,
    DEST_B      := 2,
    DEST_REJECT := 3
) USINT;
END_TYPE

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_SlotPhase :
(
    PH_MAIN   := 0,   (* on the main belt; position from encoder *)
    PH_LANE_A := 1,   (* diverted, awaiting lane A exit photoeye *)
    PH_LANE_B := 2
) USINT;
END_TYPE

TYPE ST_TrackSlot :
STRUCT
    udiSlotId      : UDINT;
    diEntryPulses  : DINT;            (* encoder count at entry edge *)
    rPositionM     : REAL;            (* leading-edge position on main belt, m *)
    eClass         : E_ProductClass;
    eDestination   : E_Destination;
    ePhase         : E_SlotPhase;
    tInLane        : TIME;            (* time since divert (lane phases) *)
    tAgeRun        : TIME;            (* time with belt commanded *)
    tMaxTravel     : TIME;            (* travel watchdog limit *)
END_STRUCT
END_TYPE
